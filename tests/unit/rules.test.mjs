import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const R = createRequire(import.meta.url)("../../extension/shared/rules.js");
const profile = {
  firstName: "Om", lastName: "Prakash", fullName: "Om Prakash", email: "o@example.com", phone: "9876543210",
  address: "Noida, Uttar Pradesh, India", addressLine1: "Noida", city: "Noida", state: "Uttar Pradesh", postalCode: "201301",
  country: "India", nationality: "Indian", citizenship: "India", totalExperienceYears: "3",
  authorizedToWorkInIndia: true, requiresSponsorship: false,
};

test("classifies common application labels", () => {
  const cases = {
    "First Name *": "firstName", "Last name": "lastName", "Full name": "fullName", "Email address": "email",
    "Mobile phone number": "phone", "Country Phone Code": "phoneCode", "City": "city", "State / Province": "state",
    "Zip/Postal code": "postalCode", "Address Line 1": "addressLine", "Country": "country", "LinkedIn profile": "linkedin",
    "Current company": "currentCompany", "Total years of experience": "experience", "Current location": "address",
  };
  for (const [label, key] of Object.entries(cases)) assert.equal(R.classify(label), key, label);
});

test("portfolio, personal website and other website map to the portfolio answer, other networks do not", () => {
  for (const label of ["Portfolio URL", "Personal website", "Website", "Other website", "Portfolio / personal site", "Website or portfolio link"]) {
    assert.equal(R.classify(label), "portfolio", label);
  }
  assert.equal(R.classify("LinkedIn URL"), "linkedin");
  assert.equal(R.classify("GitHub URL"), "github");
  for (const label of ["Twitter URL", "Company website", "Stack Overflow profile URL", "Instagram URL"]) assert.equal(R.classify(label), null, label);
  assert.equal(R.textAnswer("portfolio", { portfolio: "https://example.org/someone/" }), "https://example.org/someone/");
});

test("leaves sensitive, ambiguous and foreign-country questions for the user", () => {
  for (const label of ["Password", "Gender", "Expected salary (CTC)", "I agree to the privacy policy", "Date of birth", "Phone extension",
    "Are you authorized to work in the United States?", "Preferred work location", "Aadhaar number", "Veteran status", "Cover letter"]) {
    assert.equal(R.classify(label), null, label);
  }
});

test("uses Noida for every address-like answer and never Bhopal", () => {
  for (const key of ["city", "address", "addressLine"]) assert.match(R.textAnswer(key, profile), /^Noida/);
  assert.equal(R.textAnswer("state", profile), "Uttar Pradesh");
  assert.equal(R.textAnswer("country", profile), "India");
});

test("answers Indian-citizen / no-migration questions", () => {
  assert.equal(R.chooseOption(["Yes", "No"], "needsSponsorship", profile), 1);
  assert.equal(R.chooseOption(["No, I do not require sponsorship", "Yes, I require sponsorship"], "needsSponsorship", profile), 0);
  assert.equal(R.chooseOption(["Yes", "No"], "authorizedToWork", profile), 0);
  assert.equal(R.chooseOption(["Yes", "No"], "citizenship", profile, "Are you an Indian citizen?"), 0);
  assert.equal(R.chooseOption(["Yes", "No"], "citizenship", profile, "Are you a citizen of Brazil?"), -1);
  assert.equal(R.chooseOption(["Select", "India", "Iceland"], "country", profile), 1);
  assert.equal(R.chooseOption(["India (+91)", "United States (+1)"], "phoneCode", profile), 0);
});

test("chooses I'm interested but never 'not interested'", () => {
  assert.equal(R.chooseOption(["Not interested", "I'm interested"], null, profile), 1);
  assert.equal(R.chooseOption(["Yes, I am interested", "No"], null, profile), 0);
  assert.equal(R.chooseOption(["Not interested", "Maybe later"], null, profile), -1);
});

test("never guesses unknown choice questions", () => {
  assert.equal(R.chooseOption(["Yes", "No"], null, profile), -1);
  assert.equal(R.chooseOption(["LinkedIn", "Referral"], "firstName", profile), -1);
});

test("flags navigation controls", () => {
  for (const text of ["Next", "Save and Continue", "Submit Application", "Apply Manually", "Review and submit", "Finish", "Back"]) {
    assert.ok(R.isNavigationText(text), text);
  }
  assert.ok(!R.isNavigationText("Yes"));
});

test("Workday: only Autofill with Resume is an allowed choice", () => {
  assert.ok(R.isWorkdayAutofillChoice("Autofill with Resume", ""));
  assert.ok(R.isWorkdayAutofillChoice("", "autofillWithResume"));
  assert.ok(!R.isWorkdayAutofillChoice("Apply Manually", "applyManually"));
  assert.ok(!R.isWorkdayAutofillChoice("Use My Last Application", "useMyLastApplication"));
});

test("Workday review-page questions: employer history, hear-about, phone type", () => {
  const worked = "Have you ever worked for Visa Inc. or any of its wholly or majority-owned subsidiaries, either as an employee or contractor?";
  assert.equal(R.classify(worked), "workedForCompany");
  assert.equal(R.chooseOption(["Yes", "No"], "workedForCompany", profile, worked), 1);
  assert.equal(R.chooseOption(["Yes", "No"], "workedForCompany", { ...profile, currentCompany: "Globex" }, "Have you ever worked for Globex?"), -1);
  assert.equal(R.classify("Have you ever worked for a government or public official?"), null);
  assert.equal(R.classify("How Did You Hear About Us?"), "hearAbout");
  assert.equal(R.textAnswer("hearAbout", { referralSource: "LinkedIn" }), undefined);
  assert.equal(R.classify("Phone Device Type"), "phoneType");
  assert.equal(R.textAnswer("phoneType", profile), "Mobile");
  assert.equal(R.classify("Do you require visa sponsorship?"), "needsSponsorship");
});

test("education start year maps From/Start-year labels, end year maps to graduation", () => {
  assert.equal(R.classify("First Year Attended"), "educationStartYear");
  assert.equal(R.textAnswer("educationStartYear", { educationStartYear: "2019" }), "2019");
  assert.equal(R.classify("Last Year Attended / expected graduation year"), "graduationYear");
});

test("Workday language proficiency picks Fluent/Native-style levels from the profile", () => {
  const withLanguages = { ...profile, languageSkills: [{ name: "English", fluent: true, level: "Fluent" }, { name: "Hindi", fluent: true, level: "Native" }] };
  assert.ok(R.FLUENT_RE.test("I am fluent in this language."));
  assert.ok(R.LANGUAGE_LEVEL_RE.test("Overall"));
  assert.equal(R.languageEntry(withLanguages, "English").level, "Fluent");
  assert.ok(!R.languageEntry(withLanguages, "French"));
  const levels = ["Select One", "Beginner", "Intermediate", "Advanced", "Fluent", "Native / Bilingual"];
  assert.equal(R.chooseOption(levels, "languageProficiency", withLanguages, "Overall", { level: "Fluent" }), 4);
  assert.equal(R.chooseOption(levels, "languageProficiency", withLanguages, "Overall", { level: "Native" }), 5);
  assert.equal(R.chooseOption(levels, "languageProficiency", withLanguages, "Overall", {}), -1);
});

test("submission confirmations are recognised, pre-submit wording is not", () => {
  for (const text of ["Thank you for applying!", "Your application has been submitted.", "We've received your application", "Application successfully submitted", "You have successfully applied"]) {
    assert.ok(R.isSubmissionConfirmation(text), text);
  }
  for (const text of ["Once your application is submitted you cannot edit it", "Review your application", "Submit", "Apply now"]) {
    assert.ok(!R.isSubmissionConfirmation(text), text);
  }
});

test("host detection", () => {
  assert.ok(R.isAmazonHost("www.amazon.jobs") && R.isAmazonHost("hiring.amazon.com") && !R.isAmazonHost("notamazon.jobs.example.com"));
  assert.ok(R.isWorkdayHost("acme.wd5.myworkdayjobs.com") && !R.isWorkdayHost("example.com"));
  assert.ok(R.isRadarHost("opening-room-om306316.web.app") && !R.isRadarHost("evil.example.com"));
});

test("only a bare Apply entry button may be clicked; everything that advances stays forbidden", () => {
  for (const text of ["Apply", "Apply Now", "apply for this job", "Apply to this role ↗"]) {
    assert.ok(R.isApplyEntryText(text) && !R.isForbiddenClick(text), text);
  }
  for (const text of ["Apply Manually", "Easy Apply", "Apply with LinkedIn", "Applications", "Submit Application", "Use My Last Application"]) {
    assert.ok(!R.isApplyEntryText(text), text);
  }
  for (const text of ["Next", "Continue", "Submit", "Save and Continue", "Review and Submit", "Apply Manually", "Use My Last Application", "Apply with LinkedIn", "Finish"]) {
    assert.ok(R.isForbiddenClick(text), text);
  }
  assert.ok(!R.isForbiddenClick("Yes"));
});

test("Workday Apply entry: adventureButton Apply only, never the manual / last-application paths", () => {
  assert.ok(R.isWorkdayApplyEntry("Apply", "adventureButton"));
  assert.ok(R.isWorkdayApplyEntry("Apply Now", "adventureButton"));
  assert.ok(R.isWorkdayApplyEntry("Apply", ""));
  assert.ok(!R.isWorkdayApplyEntry("Apply Now", "somethingElse"));
  assert.ok(!R.isWorkdayApplyEntry("Apply Manually", "adventureButton"));
  assert.ok(!R.isWorkdayApplyEntry("Use My Last Application", "adventureButton"));
  assert.ok(!R.isWorkdayApplyEntry("Submit", "adventureButton"));
});

test("a noopener click on Job Radar is matched to the tab it opened by recency and site", () => {
  const note = { at: 1000, job: { url: "https://careers.acme.com/job/1" } };
  assert.ok(R.noteMatchesTab(note, "https://careers.acme.com/job/1", 5000));
  assert.ok(R.noteMatchesTab(note, "about:blank", 5000));
  assert.ok(R.noteMatchesTab(note, "", 5000));
  assert.ok(!R.noteMatchesTab(note, "https://careers.acme.com/job/1", 1000 + 16000), "too old");
  assert.ok(!R.noteMatchesTab(note, "https://evil.example.com/", 5000), "different site");
  assert.ok(!R.noteMatchesTab(null, "about:blank", 5000));
});

test("source questions take the first real option, irrespective of old rankings or profile values", () => {
  const pick = options => R.chooseOption(options, "hearAbout", { referralSource: "LinkedIn" });
  assert.equal(R.classify("How did you hear about us? *"), "hearAbout");
  assert.equal(R.classify("Referral source"), "hearAbout");
  assert.equal(pick(["Select One", "Indeed", "LinkedIn", "Employee Referral"]), 1);
  assert.equal(pick(["Back", "Apply with Indeed", "Employee Referral", "Company Website"]), 2);
  assert.equal(pick(["Search", "--", "Save and Continue", "No results"]), -1);
  assert.notEqual(R.classify("How did you learn to use CAD?"), "hearAbout");
  assert.ok(R.isReferralDetail("What is the referring employee's email?"));
});

test("employment-by questions apply to the posting employer, not any job or an unrelated company", () => {
  const key = label => R.screeningKey(label, { employerHistory: "No" }, ["exampleco", "Example Co. Careers"]);
  assert.equal(key("Have you been employed by Example Co. previously?"), "employerHistory");
  assert.equal(key("Have you previously been employed by us?"), "employerHistory");
  for (const label of ["Have you ever been employed?", "Have you been employed by another company previously?", "Have you been employed by Elsewhere Ltd?"]) assert.equal(key(label), null);
});

test("phone country code is India (+91), never a lookalike", () => {
  const pick = (options) => R.chooseOption(options, "phoneCode", profile, "Country Phone Code");
  assert.equal(pick(["British Indian Ocean Territory (+246)", "India (+91)", "Indonesia (+62)"]), 1);
  assert.equal(pick(["+1", "+44", "+91"]), 2);
  assert.equal(pick(["IN +91", "US +1"]), 0);
  assert.equal(pick(["United States", "India"]), 1);
  assert.equal(pick(["Indiana", "Pakistan (+92)", "India (+910)"]), -1);
});

test("Workday Application Questions: over 18 and other openings are Yes; consent / legal wording is not touched", () => {
  for (const label of ["Are you over 18 years of age?", "Are you 18 years or older? *", "ARE you at LEAST 18 years of age?", "Are you at least eighteen?"]) {
    assert.equal(R.screeningKey(label, { over18: "Yes" }), "over18");
    assert.equal(R.screeningKey(label, {}), undefined);
  }
  for (const label of ["Are you at least 21?", "Are you under 18?", "What is your age?", "Age range: 18 to 24?", "Are you at least 18 and do you consent?", "Enter your date of birth if over 18"]) assert.notEqual(R.screeningKey(label, { over18: "Yes" }), "over18");
  assert.equal(R.allowedQuestion("Do you accept that we use your information for other job openings?"), "otherOpenings");
  assert.equal(R.classify("Are you over 18 years of age?"), null);
  assert.equal(R.chooseOption(["Select One", "Yes", "No"], "over18", profile, "", { scoped: { over18: "No" } }), 2);
  assert.equal(R.chooseOption(["Yes", "No"], "otherOpenings", profile), 0);
  for (const label of ["I agree to the privacy policy and am over 18", "Do you consent to us using your information for other job openings and sharing it with partners and agree to the terms?", "Are you over 18 and legally authorized to work?", "Date of birth"]) {
    assert.equal(R.allowedQuestion(label), null, label);
  }
  assert.equal(R.classify("Have you worked with us before?"), "workedForCompany");
  assert.equal(R.chooseOption(["Yes", "No"], "workedForCompany", profile, "Have you worked with us before?"), 1);
  assert.equal(R.chooseOption(["Yes", "No"], "workedForCompany", { ...profile, employers: ["Acme Labs"] }, "Have you worked with us before?", { hints: ["acme labs careers"] }), -1, "the employer the user has worked for is never answered No");
});

test("tidyLabel removes required markers and doubled text, and drops a bare 'Required field'", () => {
  assert.deepEqual(R.tidyLabel("How did you learn about this job?*"), { text: "How did you learn about this job?", required: true });
  assert.deepEqual(R.tidyLabel("Sex Sex"), { text: "Sex", required: false });
  assert.deepEqual(R.tidyLabel("Website (optional)"), { text: "Website", required: false });
  assert.equal(R.tidyLabel("Required field").text, "");
  assert.equal(R.tidyLabel("*").text, "");
  const long = "Will you now or in the future require a work permit, visa or additional sponsorship to work in this country?";
  assert.equal(R.tidyLabel(`${long}*`).text, long, "long labels are kept whole");
});

test("Greenhouse legal-right and permit/visa questions are told apart by meaning, not page order", () => {
  const right = "Do you have the legal right to work in the country where this job is located?";
  const permit = "Will you now or in the future require a work permit, visa or additional sponsorship to work in this country?";
  assert.equal(R.classify(right), "authorizedToWork");
  assert.equal(R.classify(permit), "needsSponsorship");
  assert.equal(R.classify("Are you legally authorized to work in India and do you require visa sponsorship?"), null, "a combined question is left for the user");
  assert.equal(R.classify("Are you legally authorized to work in the United States?"), null);
  assert.equal(R.classify("What is your primary residence (City, State)?"), "city");
  assert.equal(R.classify("Have you previously worked for Zenith Corp?"), "workedForCompany");
  assert.equal(R.classify("How did you learn about this job?"), "hearAbout");
  assert.equal(R.classify("Current title"), "currentTitle");
});

test("work authorization follows the posting's country: India yes, another or unknown country left for review on strict pages", () => {
  assert.equal(R.postingCountry("Bangalore, India"), "india");
  assert.equal(R.postingCountry("Noida"), "india");
  assert.equal(R.postingCountry("Austin, United States"), "other");
  assert.equal(R.postingCountry("Remote"), "unknown");
  assert.equal(R.postingCountry("India or Singapore"), "unknown", "mixed locations are not confirmed");
  assert.equal(R.workAuthPolicy({ strict: true, answers: null, url: "https://job-boards.greenhouse.io/x/jobs/1", evidence: "Bangalore, India" }), true);
  assert.equal(R.workAuthPolicy({ strict: true, answers: null, url: "https://job-boards.greenhouse.io/x/jobs/1", evidence: "Austin, United States" }), false);
  assert.equal(R.workAuthPolicy({ strict: true, answers: null, url: "https://job-boards.greenhouse.io/x/jobs/1", evidence: "" }), false, "unknown country on a strict page");
  assert.equal(R.workAuthPolicy({ strict: false, answers: null, url: "https://jobs.example.com/1", evidence: "" }), true, "a generic page keeps the existing India default");
  assert.equal(R.workAuthPolicy({ strict: false, answers: null, url: "https://jobs.example.com/1", evidence: "Dublin, Ireland" }), false);
  const answers = { indiaPostings: ["/zenithcorp/jobs/7003", "x"] };
  assert.equal(R.workAuthPolicy({ strict: true, answers, url: "https://job-boards.greenhouse.io/zenithcorp/jobs/7003", evidence: "" }), true, "a posting confirmed in the private profile");
  assert.equal(R.workAuthPolicy({ strict: true, answers, url: "https://job-boards.greenhouse.io/zenithcorp/jobs/7004", evidence: "" }), false, "a short entry never confirms anything");
  assert.equal(R.chooseOption(["Yes", "No"], "authorizedToWork", profile, "", { workAuth: false }), -1);
  assert.equal(R.chooseOption(["Yes", "No"], "needsSponsorship", profile, "", { workAuth: false }), -1);
  assert.equal(R.chooseOption(["Yes", "No"], "authorizedToWork", profile, "", { workAuth: true }), 0);
  assert.equal(R.chooseOption(["Yes", "No"], "needsSponsorship", profile, "", { workAuth: true }), 1);
});

test("employer-scoped answers are found only for their own employer, never by ATS host alone", () => {
  const p = {
    employerAnswers: [
      { match: { host: "smartrecruiters.com", company: "Zentrix" }, answers: { gender: "Male", currentSalary: "INR 100" } },
      { match: { company: "PayWave", path: "/paywave" }, answers: { currentSalary: "INR 200" } },
      { match: { company: "Zenith Corp", path: "/zenithcorp" }, answers: { gender: "Male" } },
      { match: { company: "ab" }, answers: { gender: "Male" } },
    ],
  };
  const find = (host, path, company = "") => R.scopedAnswers(p, { host, path, company });
  assert.equal(find("jobs.smartrecruiters.com", "/oneclick-ui/company/ZentrixGroup/publication/1").currentSalary, "INR 100");
  assert.equal(find("jobs.smartrecruiters.com", "/PayWave/743999-software-engineer").currentSalary, "INR 200");
  assert.equal(find("jobs.smartrecruiters.com", "/SomeOtherCo/1-engineer"), null, "another SmartRecruiters employer gets nothing");
  assert.equal(find("jobs.smartrecruiters.com", "/x/1", "Zentrix Group").gender, "Male", "the job's company can identify the employer");
  assert.equal(find("boards.greenhouse.io", "/otherco/jobs/1"), null);
  assert.equal(find("job-boards.greenhouse.io", "/zenithcorp/jobs/7001").gender, "Male");
  assert.equal(find("www.abc.com", "/jobs/1"), null, "a name shorter than three letters never matches");
  assert.equal(R.scopedAnswers({}, { host: "h", path: "/p" }), null);
});

test("profile-level compensation, notice and experience-band defaults sit under employer-scoped answers", () => {
  const p = { defaultAnswers: { currentSalary: "1000", expectedSalary: "2000", noticePeriod: "16 to 30 Days", experienceBand: "2-3 years", gender: "Male", currentVariable: "5" } };
  assert.deepEqual(R.pageAnswers(p, null), { currentSalary: "1000", expectedSalary: "2000", noticePeriod: "16 to 30 Days", experienceBand: "2-3 years" }, "gender and variable pay can never be defaults");
  assert.deepEqual(R.pageAnswers(p, { currentSalary: "9", experienceBand: "3-6 years", gender: "Male" }), { currentSalary: "9", expectedSalary: "2000", noticePeriod: "16 to 30 Days", experienceBand: "3-6 years", gender: "Male" });
  assert.equal(R.pageAnswers({}, null), null);
  const answers = R.pageAnswers(p, null);
  assert.equal(R.classifyScoped("Expected CTC *", answers), "expectedSalary");
  assert.equal(R.classifyScoped("Current Fixed Compensation", answers), "currentSalary");
  assert.equal(R.classifyScoped("How many years of relevant work experience related to this position do you have?", answers), "experienceBand");
  assert.equal(R.scopedChoice(["Select One", "0-1 years", "2-3 years", "4-6 years"], answers.experienceBand), 2);
  assert.equal(R.classifyScoped("Current Variable Compensation", answers), null, "no variable pay without an employer entry");
  assert.equal(R.classifyScoped("Gender", answers), null);
  assert.equal(R.scopedChoice(["Immediate Joiner", "Less than 15 Days", "16 to 30 Days", "31 to 60 Days"], answers.noticePeriod), 2);
  // The employer company matches inside a run-together name like PAYWAVELIMITED.
  const e = { employerAnswers: [{ match: { company: "PayWave" }, answers: { gender: "Male" } }] };
  assert.equal(R.scopedAnswers(e, { host: "jobs.smartrecruiters.com", path: "/oneclick-ui/company/PAYWAVELIMITED/publication/1", company: "PAYWAVE LIMITED" }).gender, "Male");
});

test("configured screening answers win for these questions, not for other employer-specific questions", () => {
  const screeningAnswers = { employerHistory: "Yes", relativesAtEmployer: "Yes", jobLocationEligibility: "No", futureSponsorship: "Yes", applicationAccommodation: "Yes" };
  const employer = { priorAssociation: "No", knowsAssociate: "No", eligibleToWork: "Yes", requiresSponsorship: "No" };
  const labels = [
    ["employerHistory", "Are you now, or have you previously been employed in any capacity by Forcepoint (either as a regular employee or any type of contract position)?"],
    ["employerHistory", " ARE you NOW or   have you previously been employed? *"],
    ["employerHistory", "Are you now, or have you previously been employed by Example Bank?"],
    ["relativesAtEmployer", "Do you have any relatives employed by Forcepoint?"],
    ["jobLocationEligibility", "Are you legally eligible to work in the country where this job is located?"],
    ["jobLocationEligibility", "Select One Are you legally authorised to work in the location of this job? (required)"],
    ["futureSponsorship", "Will you now or in the future require sponsorship?"],
    ["futureSponsorship", "Will you now, or in the future, require sponsorship or assistance to work in this location? *"],
    ["futureSponsorship", "Will you need sponsorship for employment visa status in the future?"],
    ["applicationAccommodation", "Do you have the need for a special accommodation during the application process?"],
  ];
  for (const scoped of [null, employer]) {
    const answers = R.pageAnswers({ screeningAnswers }, scoped);
    for (const [key, label] of labels) {
      assert.equal(R.screeningKey(label, answers), key, label);
      const options = ["Select One", "No", "YES"];
      assert.equal(R.chooseOption(options, key, {}, label, { scoped: answers, workAuth: false }), screeningAnswers[key] === "Yes" ? 2 : 1);
      assert.equal(R.scopedText(key, answers), undefined);
    }
  }
  const legacy = R.pageAnswers({ screeningAnswers: { jobLocationEligibility: "maybe", employerHistory: "", relativesAtEmployer: ["Yes"], gender: "Yes" } }, employer);
  assert.deepEqual(legacy, employer, "blank, invalid or unlisted screening choices do not replace older answers");
  for (const [, label] of labels) assert.equal(R.screeningKey(label, legacy), undefined);
  const answers = R.pageAnswers({ screeningAnswers }, employer);
  assert.equal(R.classifyScoped("Have you previously been associated with Sample Co?", answers), "priorAssociation");
  assert.equal(R.classifyScoped("Are you connected to any Sample Co associates?", answers), "knowsAssociate");
  assert.equal(R.screeningKey("Are you now, or have you previously been employed by us and do you consent to verification?", answers), null);
  assert.equal(R.chooseOption(["Yes, I agree", "I'm interested"], "applicationAccommodation", {}, "", { scoped: answers }), -1);
});

test("screening choices do not classify unrelated employment, authorization, consent or medical questions", () => {
  const answers = { employerHistory: "Yes", relativesAtEmployer: "Yes", jobLocationEligibility: "Yes", futureSponsorship: "Yes", applicationAccommodation: "Yes" };
  for (const label of [
    "Are you now, or have you previously been unemployed?",
    "Do you have any relatives employed by a competitor?",
    "Do you have any relatives employed by our company and do you consent to a background check?",
    "Do you have any relatives employed by us? Would you authorize a background check?",
    "Are you legally eligible to work without sponsorship?",
    "Are you legally eligible to work in Canada?",
    "Will you now or in the future require sponsorship for a conference?",
    "Will you require sponsorship for a work visa and do you need to relocate?",
    "Do you require sponsorship?", "Please describe any special accommodation you need during the application process.",
    "Do you require a reasonable accommodation to perform the essential functions of this job?",
    "Do you have a disability or medical condition requiring accommodation during the application process?",
    "Do you consent to our special accommodation policy during the application process?",
  ]) assert.ok(!R.screeningKey(label, answers), label);
});

test("scoped questions: right unit and part only, exact option only, identifiers never", () => {
  const a = {
    gender: "Male", website: "https://github.com/ada", governmentOfficial: "No",     currentSalary: "INR 1111111", expectedSalary: "2,222,222",
        currentVariable: "0", currentUnvested: "3333333", noticePeriod: "Less than 45 days", experienceBand: "4-7 years", qualification: "BE/Btech", preferredLocation: "Bangalore",
    otherOffer: "No", knowsAssociate: "No", priorAssociation: "No", automatedConsent: "Yes", currentLocation: "Noida",
  };
  const cl = (label) => R.classifyScoped(label, a);
  assert.equal(cl("Sex"), "gender");
  assert.equal(cl("Gender"), "gender");
  assert.equal(cl("Website"), "website");
  assert.equal(cl("Website or portfolio link"), null);
  assert.equal(cl("Current annual salary (INR)"), "currentSalary");
  assert.equal(cl("Expected annual salary (INR)"), "expectedSalary");
  assert.equal(cl("Current monthly salary (INR)"), null, "monthly pay is never an annual figure");
  assert.equal(cl("Current salary in USD"), null);
  assert.equal(cl("Current salary (in lakhs)"), null);
  assert.notEqual(cl("Expected variable pay"), "currentVariable", "expected variable pay never gets the current variable figure");
  assert.notEqual(cl("Expected variable pay"), "expectedSalary");
  assert.equal(cl("Current variable compensation (INR)"), "currentVariable");
  assert.equal(cl("Current unvested options / RSU value"), "currentUnvested");
  assert.equal(cl("Preferred work location"), "preferredLocation");
  assert.equal(cl("Current location"), "currentLocation");
  assert.equal(cl("Notice period"), "noticePeriod");
  assert.equal(cl("Are you connected to any Zentrix associates?"), "knowsAssociate");
  assert.equal(cl("Do you have any other offer in hand?"), "otherOffer");
  assert.equal(cl("Have you earlier been associated with Zentrix?"), "priorAssociation");
  assert.equal(cl("Do you consent to automated recruitment through TalentHub?"), "automatedConsent");
  assert.equal(cl("I have read the privacy policy and consent"), null, "other consent is never broadened");
  assert.equal(cl("PAN number"), null);
  assert.equal(cl("Aadhaar number"), null);
  assert.equal(R.classifyScoped("Gender", { website: "x" }), null, "no saved answer, no scoped key");
  assert.equal(R.classifyScoped("Gender", null), null);

  assert.equal(R.scopedChoice(["Female", "Male", "Decline to self-identify"], "Male"), 1);
  assert.equal(R.scopedChoice(["Female"], "Male"), -1, "Male never matches Female");
  assert.equal(R.scopedChoice(["Select", "Less than 45 days", "45 - 90 days"], "Less than 45 days"), 1);
  assert.equal(cl("Current Notice Period *"), "noticePeriod", "a notice period dropdown is not mistaken for a salary question");
  assert.equal(R.scopedChoice(["Select", "Immediately", "Less than 15 Days", "16 to 30 Days", "31 to 60 Days"], "16 to 30 Days"), 3);
  assert.equal(R.scopedChoice(["Immediately", "16-30 days", "31-60 days"], "16 to 30 Days"), 1, "a range written with a dash is the same option");
  assert.equal(R.scopedChoice(["Immediately", "Less than 15 Days", "31 to 60 Days"], "16 to 30 Days"), -1, "no neighbouring range is ever picked instead");
  assert.equal(R.scopedChoice(["1-3 years", "4 - 7 years", "8+ years"], "4-7 years"), 1);
  assert.equal(R.scopedChoice(["Bengaluru", "Pune"], "Bangalore"), 0);
  assert.equal(R.scopedChoice(["BE / B.Tech", "ME / M.Tech"], "BE/Btech"), 0, "punctuation differences still match the same option");
  assert.equal(R.scopedChoice(["ME / M.Tech", "Diploma"], "BE/Btech"), -1, "no looser match than the whole answer");
  assert.equal(R.scopedChoice(["Yes", "No - not connected"], "No"), 1);
  assert.equal(R.scopedChoice(["1111111", "2222222"], "2222222"), 1);

  assert.equal(R.scopedText("currentSalary", a), "1111111");
  assert.equal(R.scopedText("expectedSalary", a), "2222222");
  assert.equal(R.scopedText("currentVariable", a), "0");
  assert.equal(R.scopedText("website", a), "https://github.com/ada");
  assert.equal(R.scopedText("qualification", a), undefined, "a pick-list answer is never typed");
  assert.equal(R.scopedText("gender", a), undefined);
  assert.equal(R.chooseOption(["Female", "Male"], "gender", profile, "Sex", { scoped: a }), 1);
  assert.equal(R.chooseOption(["Female", "Male"], "gender", profile, "Sex", {}), -1, "without scoped answers nothing is chosen");
});

test("Workday Application Questions for one employer: identity, eligibility, sponsorship, SMS and AI consent are answered only for it", () => {
  const p = {
    employerAnswers: [
      { match: { host: "myworkdayjobs.com", hostLabel: "globex", company: "Globex" }, answers: { identityVerification: "Yes", eligibleToWork: "Yes", requiresSponsorship: "No", smsConsent: "Opt-In", automatedConsent: "Opt-In" } },
    ],
  };
  const find = (host, path = "/en-US/Careers/job/1", company = "") => R.scopedAnswers(p, { host, path, company });
  const a = find("globex.wd5.myworkdayjobs.com");
  assert.equal(find("acme.wd5.myworkdayjobs.com", "/en-US/Careers/job/1", "Globex Analyst"), null, "another Workday tenant never gets it, even with the name in the title");
  assert.equal(find("acme.wd5.myworkdayjobs.com", "/en-US/globex/job/1"), null);
  assert.equal(find("globex.com"), null, "the tenant label is required on the Workday host");
  const cl = (label) => R.classifyScoped(label, a);
  assert.equal(cl("Are you able to provide proof of identity and eligibility to work upon hire? *"), "identityVerification");
  assert.equal(cl("Are you legally eligible to work in the location of this job? *"), "eligibleToWork");
  assert.equal(cl("Will you now or in the future require sponsorship or assistance to work in this location? *"), "requiresSponsorship");
  assert.equal(cl("Would you like to receive SMS text messages about your application? *"), "smsConsent");
  assert.equal(cl("Mobile number for SMS"), null, "a phone box is never the SMS consent question");
  assert.equal(cl("Do you consent to the use of AI or automated tools to process your application?"), "automatedConsent");
  assert.equal(cl("Gender identity"), null, "demographics are not an identity check");
  assert.equal(R.classifyScoped("Are you legally eligible to work in this location?", {}), null, "an employer without the saved answer gets none");

  const choose = (options, key) => R.chooseOption(options, key, profile, "", { scoped: a, workAuth: false });
  assert.equal(choose(["Select One", "Yes", "No"], "identityVerification"), 1);
  assert.equal(choose(["Select One", "Yes", "No"], "eligibleToWork"), 1, "a scoped answer is not held back by the India-only default");
  assert.equal(choose(["Select One", "Yes", "No"], "requiresSponsorship"), 2);
  assert.equal(choose(["Select One", "Opt-In", "Opt-Out"], "smsConsent"), 1);
  assert.equal(choose(["Select One", "Opt-Out", "Opt-In"], "automatedConsent"), 2);
  assert.equal(choose(["Select One", "Opt-Out"], "smsConsent"), -1, "never the opposite choice");
});

test("Workday Degree: the bachelor's level option is chosen, never another level", () => {
  const list = ["Select One", "Doctorate or Equivalent (ISCED 8: PhD, DPhil)", "Master's or Equivalent Second Degree (ISCED 7: MA, MSc, MEng, MBA)",
    "Bachelor's or Equivalent First-Degree (ISCED 6: BA, BSc, BEng, LLB, etc.)", "Short-Cycle Tertiary Education (ISCED 5)", "Upper Secondary (ISCED 3)"];
  const withDegree = (degree) => ({ ...profile, degree, education: [{ school: "Sample Institute", degree: "Bachelors" }] });
  assert.equal(R.chooseOption(list, "degree", withDegree("B.Tech"), "Degree"), 3);
  assert.equal(R.chooseOption(list, "degree", { ...profile, degree: "Bachelors" }, "Degree"), 3);
  assert.equal(R.chooseOption(list.filter((_, i) => i !== 3), "degree", withDegree("B.Tech"), "Degree"), -1, "no bachelor's option, nothing else is chosen");
  assert.equal(R.chooseOption(list, "degree", { ...profile, degree: "M.Tech", education: [{ school: "Sample Institute", degree: "Masters" }] }, "Degree"), 2);
  assert.equal(R.chooseOption(["Bachelor of Technology", "Bachelor of Arts", "Master of Arts"], "degree", withDegree("B.Tech"), "Degree"), -1, "two bachelor's options and no exact one: left for the user");
  assert.equal(R.degreeLevel("Master's or Equivalent Second Degree (ISCED 7: MA, MSc, MEng)"), "master");
  assert.equal(R.degreeLevel("Bachelor's or Equivalent First-Degree (ISCED 6: BA, BSc, BEng, LLB, etc.)"), "bachelor");
  assert.equal(R.degreeLevel("To be decided"), "", "the word 'be' is not B.E.");
});

test("Workday School: the configured search text is typed and only the exact named result is chosen", () => {
  const p = { ...profile, education: [{ school: "Example Institute of Technology", searchText: "Q Z", optionText: "Example Institute of Technology",
    optionTextAliases: ["Q Z Example Institute of Technology"] }] };
  assert.deepEqual(R.schoolSearch(p), { search: "Q Z", option: "Example Institute of Technology" });
  assert.deepEqual(R.schoolSearch({ ...profile, education: [{ school: "Example Institute of Technology" }] }), { search: "", option: "" }, "nothing configured, nothing assumed");
  const results = ["Q. Z. Example Bihar University", "Q Z Example Institute of Technology", "Q Z Example College"];
  assert.equal(R.chooseOption(results, "university", p, "School or University"), 1, "exact name, not the first result");
  assert.equal(R.chooseOption(results.filter((_, i) => i !== 1), "university", p, "School or University"), -1, "no exact result: left for review");
  assert.equal(R.chooseOption([results[1], results[1]], "university", p, "School or University"), -1, "ambiguous: left for review");
  assert.equal(R.chooseOption(["q z  example institute of technology"], "university", p, "School or University"), 0, "case and spacing do not matter");
  assert.equal(R.chooseOption(["Q Z Example Institute of Technology Annex"], "university", p, "School or University"), -1, "a longer name is not the school");
  assert.equal(R.chooseOption(["Another Institute", "Q Z Example Institute of Technology"], "university", p, "School or University"), 1, "a confirmed prior ATS option remains supported");
  assert.equal(R.chooseOption(["Arbitrary first result", "A different school"], "university", { ...profile, education: [{ school: "Example Institute of Technology", searchText: "Example" }] }, "School or University"), -1, "no unconfirmed school is guessed");
  const fieldProfile = { education: [{ school: "Example Institute", fieldOfStudy: "Computing", fieldOfStudyOption: "Computer and Information Science" }] };
  assert.equal(R.chooseOption(["Accounting", "Computer and Information Science"], "fieldOfStudy", fieldProfile, "Field of Study", { education: true }), 1, "the confirmed exact field option is selected");
  assert.equal(R.chooseOption(["Accounting", "Computing and Systems"], "fieldOfStudy", fieldProfile, "Field of Study", { education: true }), -1, "similar but unconfirmed fields are not guessed");
});

test("Workday phone: beside a +91 picker only the ten national digits are typed", () => {
  const p = { phone: "9876543210", phoneCountryCode: "+91" };
  assert.equal(R.nationalPhone(p), "9876543210");
  assert.equal(R.nationalPhone({ phone: "+91 98765 43210" }), "9876543210");
  assert.equal(R.nationalPhone({ phone: "919876543210" }), "9876543210");
  assert.equal(R.nationalPhone({ phone: "09876543210" }), "9876543210");
  assert.equal(R.nationalPhone({ phone: "9198765432" }), "9198765432", "a ten-digit number that starts with 91 is never trimmed");
  assert.equal(R.phoneValue(p, { separateCode: true }), "9876543210");
  assert.equal(R.phoneValue({ phone: "+91 9876543210" }, { separateCode: true }), "9876543210");
  assert.equal(R.phoneValue(p, { placeholder: "+91 98765 43210" }), "+919876543210", "a lone international box keeps the code");
  assert.equal(R.phoneValue(p, {}), "9876543210");
  assert.equal(R.phoneValue({}, { separateCode: true }), "");
});

test("Workday My Experience: roles are matched by title / employer / date, parser noise is corrected, status conflicts are flagged", () => {
  const p = {
    address: "14 Sample Residency, Block C, Testville", addressLine1: "Sample Residency", postalCode: "000000", parserNoise: ["Foobank", "Barfin"],
    workHistory: [
      { title: "Software Engineer", company: "Acme Cloud", location: "Noida", from: "04/2025", current: true, description: "Built things." },
      { title: "Software Developer Engineer", company: "Initech", aliases: ["Initech Pvt"], location: "Gurugram", from: "09/2023", to: "04/2025", current: false },
      { title: "Product Validation Intern", company: "Hooli", location: "Noida", from: "01/2023", to: "06/2023", current: false },
    ],
    education: [{ school: "Example Institute of Technology", degree: "B.Tech" }],
  };
  assert.equal(R.matchWorkEntry({ title: "Software Developer Engineer", company: "Foobank, Barfin", start: "09/2023" }, p), 1);
  assert.equal(R.matchWorkEntry({ title: "product validation intern", company: "", start: "" }, p), 2);
  assert.equal(R.matchWorkEntry({ title: "Software Engineer", company: "Acme Cloud Pvt Ltd", start: "04/2025" }, p), 0);
  assert.equal(R.matchWorkEntry({ title: "Barista", company: "Cafe", start: "01/2020" }, p), -1);
  assert.equal(R.matchWorkEntry({ title: "Barista", company: "", start: "04/2025" }, p), -1, "a date alone is not enough");

  assert.equal(R.companyNeedsFix("Foobank, Barfin", p.workHistory[1], p), true);
  assert.equal(R.companyNeedsFix("Barfin", p.workHistory[1], p), true);
  assert.equal(R.companyNeedsFix("Initech", p.workHistory[1], p), false);
  assert.equal(R.companyNeedsFix("Initech Pvt Ltd", p.workHistory[1], p), false, "a correct name is not rewritten");
  assert.equal(R.companyNeedsFix("", p.workHistory[1], p), true);
  assert.equal(R.locationNeedsFix("14 Sample Residency, Block C, Testville", p.workHistory[0], p), true, "the home address is not a work location");
  assert.equal(R.locationNeedsFix("Noida", p.workHistory[0], p), false);
  assert.equal(R.locationNeedsFix("Pune", p.workHistory[0], p), false, "a deliberate city is left alone");
  assert.equal(R.descriptionNeedsFix(""), true);
  assert.equal(R.descriptionNeedsFix("Did work. PROJECTS Tool"), true);
  assert.equal(R.descriptionNeedsFix("Did work."), false);
  assert.match(R.statusConflict(p.workHistory[1], true), /ended 04\/2025/);
  assert.equal(R.statusConflict(p.workHistory[1], false), "");
  assert.match(R.statusConflict(p.workHistory[0], false), /is current/);
  assert.deepEqual(R.splitDate("04 / 2025"), { month: "04", year: "2025" });
  assert.equal(R.splitDate("2025"), null);
});

test("Workday Education: only Education 2 goes, only when Education 1 is the resume's degree, never by renumbering", () => {
  const p = { education: [{ school: "Example Institute of Technology" }] };
  const school = "Example Institute of Technology";
  assert.deepEqual(R.planEducationDelete([{ n: 1, school }, { n: 2, school: "Some School" }], p), { remove: 2, flag: "" });
  assert.deepEqual(R.planEducationDelete([{ n: 1, school: "Example Institute  of Technology" }, { n: 2, school: "" }], p), { remove: 2, flag: "" }, "a spacing variant is the same school");
  assert.equal(R.planEducationDelete([{ n: 1, school }], p).remove, 0, "nothing to delete once it is gone (no renumbering deletes)");
  assert.equal(R.planEducationDelete([{ n: 1, school: "Other College" }, { n: 2, school }], p).remove, 0);
  assert.match(R.planEducationDelete([{ n: 1, school: "Other College" }, { n: 2, school }], p).flag, /not the degree/);
  assert.equal(R.planEducationDelete([{ n: 1, school }, { n: 2, school: "A" }, { n: 3, school: "B" }], p).remove, 2);
  assert.equal(R.planEducationDelete([{ n: 1, school }, { n: 3, school: "B" }], p).remove, 0, "ambiguous rows are left alone");
  assert.equal(R.planEducationDelete([{ n: 1, school: "" }, { n: 2, school: "X" }], p).remove, 0, "an unreadable Education 1 is left alone");
  assert.equal(R.planEducationDelete([{ n: 1, school }, { n: 2, school: "X" }], { education: [{ school }, { school: "Two" }] }).remove, 0, "two degrees on the resume: nothing is removed");
  assert.equal(R.schoolFix("Example Institute of Technolgy", p), school);
  assert.equal(R.schoolFix(school, p), "");
  assert.equal(R.schoolFix("Different College", p), "");
  for (const text of ["Delete", "Remove", "Delete Education", "Remove education 2", "delete education"]) assert.ok(R.isEducationDeleteControl(text, 2), text);
  for (const text of ["Delete Education 1", "Delete Work Experience 2", "Delete resume", "Remove Certification", "Next"]) assert.ok(!R.isEducationDeleteControl(text, 2), text);
  for (const text of ["Delete", "Remove", "Delete Language", "Remove languages 3", "delete this language"]) assert.ok(R.isLanguageDeleteControl(text, 3), text);
  for (const text of ["Delete Languages 2", "Delete Education 3", "Delete Work Experience 3", "Remove Skill", "Save and Continue", "Next"]) assert.ok(!R.isLanguageDeleteControl(text, 3), text);
});

test("SmartRecruiters: only the exact 'I'm interested' call to action, on its own pages, is clickable", () => {
  for (const text of ["I'm interested", "I’m interested", "I am interested ↗", "I'm Interested →"]) assert.ok(R.isSmartRecruitersInterested(text), text);
  for (const text of ["Refer a friend", "I'm not interested", "I'm interested in other jobs", "Apply With LinkedIn", "Share", "Submit", "Next"]) assert.ok(!R.isSmartRecruitersInterested(text), text);
  assert.ok(R.isSmartRecruitersHost("jobs.smartrecruiters.com") && R.isSmartRecruitersHost("smartrecruiters.com") && !R.isSmartRecruitersHost("smartrecruiters.com.evil.example"));
  const page = "https://jobs.smartrecruiters.com/PayWave/743999-software-engineer";
  assert.ok(R.isSafeEntryHref("", page));
  assert.ok(R.isSafeEntryHref("/oneclick-ui/company/PayWave/publication/1", page));
  assert.ok(R.isSafeEntryHref("https://jobs.smartrecruiters.com/oneclick-ui/company/PayWave/publication/1", page));
  for (const href of ["mailto:a@example.com", "javascript:void(0)", "https://evil.example.com/apply", "tel:123"]) assert.ok(!R.isSafeEntryHref(href, page), href);
});


