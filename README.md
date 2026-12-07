# Job Apply Assistant

A Microsoft Edge (Chromium, Manifest V3) extension that fills job-application forms from **your** profile and resume,
then **stops so you can review**. You stay in control of every step: it never submits an application.

> Provided as is. You are responsible for the accuracy of everything submitted in your name and for following each
> job site's terms of use. Always review every field before you continue or submit.

## Safety stance

| It does | It never does |
|---|---|
| Fills the fields it recognises, then waits for you | Advance a step on its own, or submit / finish / confirm an application |
| Offers a **Continue** button that you click yourself; it activates one clearly labelled **Next**, **Continue** or **Save and Continue** step once and keeps the site's validation | Turn Submit, Finish, Apply, sign-in or consent buttons into Continue (Continue stays disabled when no safe step is found) |
| Waits on login screens until the form appears | Type passwords or one-time codes |
| Leaves sensitive questions for you | Fill government IDs (PAN, Aadhaar, passport, SSN), date of birth, EEO / gender / disability / veteran / religion, consent, privacy or terms boxes through its general rules |
| Attaches your resume to a resume/CV upload once per page | Click "Add" buttons for repeating sections |
| Skips Amazon job pages (they require your login) | Guess answers it doesn't know: they are listed under **Needs you** |

Employer-specific answers you write yourself in `employerAnswers` (see below) are used only for that one employer.

## 1. Download

Choose one:

- **ZIP:** on GitHub click **Code → Download ZIP**, or download
  <https://github.com/om306316/job-apply/archive/refs/heads/main.zip>
- **Git:** `git clone https://github.com/om306316/job-apply.git`

Unzip or clone into a **permanent folder** (for example `C:\Tools\job-apply`). Edge loads the extension straight from
that folder, so don't delete or move it afterwards.

## 2. Add your details (before loading the extension)

Without your own profile the extension falls back to the **placeholder data** in
`extension/data/profile.example.json` ("First Last", `you@example.com`, …). Never submit an application filled with it.

Pick one way:

**a) With Node.js** (from the project folder):

```
npm run setup -- "C:\path\to\your resume.pdf"
```

You can also set the `JOB_APPLY_RESUME` environment variable to the resume path and run `npm run setup`.
The script:
- copies the PDF to `extension/data/resume.pdf`,
- creates `extension/data/profile.json` from the example (only if it doesn't exist yet),
- sets `resumeFileName` to your PDF's file name. Employer sites see this name. To use a different name, set `JOB_APPLY_UPLOAD_NAME`.

Running it again replaces `resume.pdf` and updates `resumeFileName` in `profile.json`.
Then open `extension/data/profile.json` and replace every placeholder with your details.

**b) Without Node.js:**

1. Copy `extension/data/profile.example.json` to `extension/data/profile.json` and edit it.
2. Put your resume at `extension/data/resume.pdf`.
3. Set `"resumeFileName"` in `profile.json` to the file name employers should see (for example `"Jane Doe.pdf"`).

**c) In the browser:** after installing, right-click the toolbar icon → **Extension options**. Paste your profile JSON and
choose a resume PDF. These are stored in the browser and override the files above. Use **Use files from the extension
folder** to go back to the files.

`extension/data/profile.json` and `extension/data/resume.pdf` are git-ignored. **Never commit or share them.**

### Profile fields that matter

See `extension/data/profile.example.json` for the full template.

| Field(s) | Used for |
|---|---|
| `firstName`, `lastName`, `fullName`, `email` | Name and contact fields. Workday's resume parser capitalization is corrected when it matches your name |
| `phone`, `phoneCountryCode` | Phone fields. When the form has a separate country-code control, it types only the national number |
| `address`, `addressLine1`, `city`, `state`, `postalCode`, `country` | Every address / city / location answer |
| `nationality`, `citizenship`, `authorizedToWorkInIndia`, `requiresSponsorship` | Citizenship, work-authorisation and visa/sponsorship questions |
| `linkedin`, `github`, `portfolio` | Matching link fields (portfolio goes to "Website / Portfolio" fields) |
| `currentCompany`, `currentTitle`, `totalExperienceYears`, `workHistory` | Experience fields and correcting parser mistakes in Workday's work history |
| `degree`, `fieldOfStudy`, `university`, `graduationYear`, `educationStartYear`, `education` | Education fields. In `education[0]`, `optionText`/`optionTextAliases` name the school option to pick in Workday, `parsedSchoolAliases` are known resume-parser misspellings, and `fieldOfStudyOption` is the exact field-of-study option label |
| `employers` | "Have you worked for …?" questions |
| `parserNoise` | Company names a resume parser wrongly extracts; they are replaced |
| `languageSkills` | Workday Languages rows (fluent flag and the level you choose to claim) |
| `screeningAnswers` | Yes/No answers that apply to every employer: `employerHistory`, `relativesAtEmployer`, `jobLocationEligibility`, `futureSponsorship`, `applicationAccommodation`, `over18`. Leave blank to skip |
| `defaultAnswers` | `currentSalary`, `expectedSalary`, `noticePeriod`, `experienceBand` for every employer |
| `employerAnswers` | `[{ "match": { "host", "hostLabel", "company", "path" }, "answers": { … } }]`: answers for **one** employer only; they win over `defaultAnswers` |
| `resumeFileName` | File name employers see for the attached resume |

After changing `profile.json`, reload the extension (see below).

## 3. Install in Edge

1. Open `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder inside the project folder.
4. Pin **Job Apply Assistant** to the toolbar (puzzle-piece icon → pin).

Use the Edge profile you normally browse with, so sites you are signed in to stay signed in.
**After any change** to the extension files or `profile.json`, click **Reload** on the extension's card in
`edge://extensions`, then refresh any open job tabs.

The automated tests run the extension in Playwright's Chromium. Edge is the intended browser. Other Chromium browsers
aren't tested.

## 4. Use it

1. Open a job application page and click the extension's **toolbar icon**. This turns the assistant on for that tab only
   (an "ON" badge appears); click again to turn it off.
2. A panel appears on the page. The assistant:
   - clicks a single, unambiguous **Apply** / **I'm interested** button once per tab (if unclear, click it yourself),
   - waits while a sign-in or account-creation page is shown, and carries on when the form appears,
   - fills the fields and uploads the resume.
3. Review everything. Then use the site's own button or the panel's **Continue** to go to the next step. The assistant
   fills the new step when it appears. **Submit the application yourself.**

### Panel controls

- **⏸ Pause / ▶ Resume:** stops all filling and marking. Pause applies to every tab.
- **Continue:** one manual step forward (see the safety stance). Disabled when there is no safe Next/Continue button.
- **Turn off** or **×:** stops the assistant on this tab only. It stays off after a refresh until you click the toolbar icon again.
- **Fill again:** retry fields that failed.
- **Needs you:** required fields it couldn't fill.
- Drag the title bar to move the panel; its position is remembered.

### Covered sites and flows

These have dedicated handling and automated tests (with simulated pages):

- **Workday:** in "Start Your Application" it picks **Autofill with Resume** only, waits while you sign in, then fills
  what the parser left: application source (first option at each level of "How did you hear about us?"), name
  capitalization, duplicate +91, Education 1 values, Languages, and screening questions. It deletes only the original
  **Education 2** entry, once. A **Remove languages** button removes Languages rows only after you confirm.
- **SmartRecruiters:** clicks **I'm interested** once, uploads the resume first and waits for the parser, picks the exact
  city suggestion and answers screening questions inside its custom elements.
- **Greenhouse:** work-authorisation questions follow the posting's country.
- **Other application forms:** generic matching on field labels. Custom widgets are best effort; anything uncertain goes
  to **Needs you**.
- **Amazon:** skipped.

## 5. Job Radar integration (author's tracker)

The extension also works with the author's own job tracker ("Job Radar"). Its address is hard-coded, so this part only
works on that site:

- the panel's **Start applying** queues open jobs and opens each official application page (Amazon jobs are listed as skipped),
- **Next job ▶** opens the next queued job,
- after a site shows a submission confirmation (or you press **I submitted it ✔ mark Applied**), it sets the job's
  **Mark in tracker** dropdown to **Applied**.

Everywhere else, use the toolbar icon on any application page. To connect your own tracker, change the host in:

- `extension/manifest.json`: the second `content_scripts` entry's `matches`,
- `extension/background.js`: `RADAR_URL`,
- `extension/shared/rules.js`: `isRadarHost`,

and adapt `extension/content/radar.js` to your tracker's page structure.

## India-oriented defaults

The rules were written for applicants based in India:

- Country phone-code controls are set to **India (+91)**; `phoneCountryCode` in the example is `+91`.
- Nationality / citizenship pickers choose options containing "India" from your profile values.
- "Authorized to work" and sponsorship / visa / relocation-assistance questions are answered from
  `authorizedToWorkInIndia` and `requiresSponsorship`. They are skipped when the posting's location reads as another
  country. On Greenhouse, and for employers listed in `employerAnswers`, they are answered only when the posting is
  recognised as being in India. An explicit `screeningAnswers` value applies to its own matching question.
- The example profile uses Noida, Uttar Pradesh as the sample city. Replace it with yours.

If you are elsewhere, check these answers carefully or adjust `extension/shared/rules.js`.

## Limits

- Custom dropdowns and widgets are best effort.
- A confirmation page is recognised from its wording ("Thank you for applying", "application has been submitted", …).
- Tabs that were open when you reloaded the extension need a refresh.

## Development

```
npm install
npx playwright install chromium   # once, if Playwright's Chromium isn't installed
npm test                          # unit tests for the matching rules (no browser)
npm run test:e2e                  # loads the extension into an isolated Chromium and drives simulated sites
```

`npm run test:e2e` uses a temporary browser profile, never your real one. Set `E2E_HEADED=1` to watch it.

Project layout:

```
extension/
  manifest.json          extension manifest
  background.js          queue, per-tab on/off, profile and resume loading
  shared/rules.js        field classification and answer rules
  content/filler.js      form filling on application pages
  content/ui.js          the on-page panel
  content/radar.js       Job Radar tracker integration
  options.html/.js       browser-stored profile and resume
  data/profile.example.json
scripts/setup.mjs        copies your resume and seeds profile.json
tests/unit, tests/e2e    automated tests
```
