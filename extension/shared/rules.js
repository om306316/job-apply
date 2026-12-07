"use strict";
// Pure, DOM-free logic shared by the content scripts, the service worker and the unit tests.
(() => {
  const T = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

  // Anything that moves an application forward or finalizes it. The assistant never clicks these.
  // Only two deliberate exceptions exist, each vetted below and used once per tab: the job page's own "Apply"
  // entry button (isApplyEntryText / isWorkdayApplyEntry) and Workday's "Autofill with Resume" (isWorkdayAutofillChoice).
  const NAV_RE = /\b(next|continue|submit|apply|save|finish|done|review|send|complete|confirm|proceed|finali[sz]e|register|create account|sign[\s-]*(?:in|up)|log[\s-]*in|back|previous|cancel)\b/i;
  // NAV_RE alone misses these ("Application" is not the word "apply").
  const FORBIDDEN_RE = /apply manually|last application|save (?:and|&) continue|(?:submit|review) (?:and|&) (?:submit|continue)|submit application/i;

  // Never auto-answered: credentials, identity numbers, EEO/personal data, pay and legal consents.
  const SENSITIVE_RE = /password|passcode|one[\s-]?time|\botp\b|verification code|captcha|security (?:code|question)|social security|\bssn\b|aadhaar|aadhar|\bpan\b|passport|national id|tax id|date of birth|\bdob\b|birth ?date|gender|\bsex\b|pronoun|\brace\b|ethnic|disabilit|veteran|religio|caste|marital|sexual|orientation|criminal|convict|medical|\bhealth|salary|compensation|\bctc\b|expected pay|notice period|bank|credit card|payment|consent|\bagree|acknowledg|\bterms\b|privacy|policy|certify|declaration|signature|\bage\b/i;

  const OTHER_COUNTRY_RE = /united states|\bu\.?s\.?a?\b|canada|united kingdom|\buk\b|europe|\beu\b|germany|singapore|australia|japan|china|uae|dubai/i;

  const isAmazonHost = (host) => /(^|\.)amazon\.(jobs|com|in|co\.uk)$/i.test(host || "") || /(^|\.)hiring\.amazon\./i.test(host || "");
  const isWorkdayHost = (host) => /(^|\.)(myworkdayjobs|myworkdaysite|workday)\.com$/i.test(host || "");
  const isRadarHost = (host) => /^opening-room-om306316\.(web\.app|firebaseapp\.com)$/i.test(host || "");
  const isGreenhouseHost = (host) => /(^|\.)greenhouse\.io$/i.test(host || "");
  const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ""; } };

  // Ordered: the first matching rule wins, so specific questions come before generic ones.
  const RULES = [
    ["workedForCompany", /\b(?:ever|previously|formerly)\s+(?:worked|been employed|been engaged|interned)\s+(?:for|at|with|by)\b|\bhave you (?:worked|been employed|interned)\s+(?:for|at|with)\s+(?:us|(?:this|our|the) (?:company|organi[sz]ation))\b|(?:current|former|previous)(?: or (?:current|former|previous))? employee/i],
    ["hearAbout", /^(?:(?:please (?:tell us|indicate) )?how (?:did you |you )(?:first )?(?:hear(?:d)? (?:of|about)|learn(?:ed)? (?:of|about)|find(?: out about)?|found(?: out about)?|come across)|where did you (?:first )?(?:hear (?:of|about)|find|see|learn about)) (?:us|(?:this|the|our) (?:company|job|position|opportunity|opening|vacancy|posting|role))\b|^(?:referral source|application source|source of (?:application|referral))\s*[*?:]*$/i],
    ["phoneType", /phone (?:device )?type|device type/i],
    ["needsSponsorship", /sponsor|\bvisa\b|work permit|immigration|migrat|relocation (?:assistance|support|package|help|benefit)|(?:require|need).{0,30}relocation/i],
    ["authorizedToWork", /(?:authori[sz]ed|eligible|permitted|allowed|right) to work|legally (?:able|entitled)/i],
    ["citizenship", /citizen/i],
    ["nationality", /nationality/i],
    ["firstName", /first name|given name|forename|preferred (?:first )?name|nickname/i],
    ["lastName", /last name|surname|family name/i],
    ["fullName", /^(?:your |candidate |applicant |full |legal )*name\b\*?$|full name|legal name/i],
    ["confirmEmail", /(?:confirm|verify|re-?enter|repeat|retype|re-?type)\W+(?:your\W+)?(?:e-?mail|address)|e-?mail\W+(?:confirm|verif)/i],
    ["email", /e-?mail/i],
    ["phoneCode", /country code|phone code|dial(?:ing)? code|calling code/i],
    ["phone", /phone|mobile|telephone|contact number|whats ?app/i],
    ["postalCode", /\bzip\b|postal|pin ?code|post ?code/i],
    ["addressLine", /address line|address 1|address1|street/i],
    ["city", /\bcity\b|\btown\b/i],
    ["state", /\bstate\b|province/i],
    ["country", /\bcountry\b/i],
    ["linkedin", /linkedin/i],
    ["github", /github/i],
    ["portfolio", /portfolio|website|web site|personal (?:site|url)|\bblog\b|other (?:link|url)|\burl\b/i],
    ["currentCompany", /current (?:company|employer|organi[sz]ation)|present employer|most recent (?:company|employer)|employer name|company name/i],
    ["currentTitle", /current (?:job )?(?:title|role|position|designation)|job title|most recent (?:job )?title|designation/i],
    ["experience", /(?:total|overall|professional|relevant|industry|work(?:ing)?)\s+(?:experience|years)|^(?:how many )?years?(?: of)? experience\??\*?$|experience \(in years\)|\byoe\b/i],
    ["educationStartYear", /first year attended|year attended from|(?:education|degree|course) start|start year|year of (?:joining|admission|enrol+ment)/i],
    ["graduationYear", /graduation (?:year|date)|year of (?:graduation|passing|completion)|passing year|last year attended|year attended to|end year/i],
    ["fieldOfStudy", /field of study|\bmajor\b|discipline|specializ|specialis/i],
    ["degree", /\bdegree\b|qualification/i],
    ["university", /universit|college|institut|school/i],
    ["skills", /\bskills?\b/i],
    ["languages", /\blanguages?\b/i],
    ["address", /address|current location|^location\b|where are you (?:currently )?(?:based|located)|residence/i],
  ];

  const PORTFOLIO_NEVER_RE = /twitter|facebook|instagram|tiktok|youtube|reddit|medium|stack ?overflow|behance|dribbble|kaggle|leetcode|hackerrank|codeforces|codechef|xing|discord|telegram|whatsapp|(?:company|employer|organi[sz]ation|school|university|college|referr\w*)\W+(?:web ?site|url|link)/i;

  // Allow the explicit other-openings question, not a general consent or privacy agreement.
  // Generic privacy / terms / agreement wording stays unanswered.
  const CONSENT_WORDS_RE = /privacy|polic(?:y|ies)|\bterms\b|conditions|\bagree\b|certify|declar|background|authori[sz]|\bsign/i;
  function allowedQuestion(label) {
    const text = T(label).replace(/\*\s*$/, "").trim();
    if (!text || text.length > 160 || CONSENT_WORDS_RE.test(text)) return null;
    if (/\buse (?:your )?(?:information|data|details)\b.{0,40}\bother (?:job )?(?:openings|positions|opportunities|roles|vacancies|jobs)\b/i.test(text) && /^(?:do you|would you|are you|can we|may we|i)\b/i.test(text)) return "otherOpenings";
    return null;
  }

  function classify(label) {
    const text = T(label);
    const allowed = allowedQuestion(text);
    if (allowed) return allowed;
    if (!text || SENSITIVE_RE.test(text) || /\bextension\b/i.test(text)) return null;
    for (const [key, re] of RULES) {
      if (!re.test(text)) continue;
      if (key === "workedForCompany" && /government|public (?:official|office|sector)|politic|relative|family|spouse|competitor/i.test(text)) return null;
      // "Legally authorized to work here without sponsorship?" asks both at once; neither stored answer fits it, so it is left for the user.
      if (key === "needsSponsorship" && RULES.find(([name]) => name === "authorizedToWork")[1].test(text)) return null;
      if ((key === "authorizedToWork" || key === "citizenship") && OTHER_COUNTRY_RE.test(text)) return null;
      // The portfolio answer is for the applicant's own site only, not another network's profile or somebody else's website.
      if (key === "portfolio" && PORTFOLIO_NEVER_RE.test(text)) return null;
      if (key === "address" && /preferred|desired|job location|work location|office|relocat/i.test(text)) return null;
      if (key === "university" && /high school|secondary|\b1[02]th\b/i.test(text)) return null;
      return key;
    }
    return null;
  }

  const textValues = (key, profile) => ({
    firstName: profile.firstName, lastName: profile.lastName, fullName: profile.fullName || T(`${profile.firstName} ${profile.lastName}`),
    email: profile.email, confirmEmail: profile.email, phone: profile.phone, postalCode: profile.postalCode, addressLine: profile.addressLine1,
    city: profile.city, state: profile.state, country: profile.country, linkedin: profile.linkedin, github: profile.github,
    portfolio: profile.portfolio, currentCompany: profile.currentCompany, currentTitle: profile.currentTitle,
    experience: profile.totalExperienceYears, graduationYear: profile.graduationYear, fieldOfStudy: profile.fieldOfStudy,
    degree: profile.degree, university: profile.university, skills: profile.skills, languages: profile.languages,
    address: profile.address, nationality: profile.nationality, citizenship: profile.citizenship,
    educationStartYear: profile.educationStartYear, phoneType: "Mobile",
  })[key];

  // Workday "Languages" rows: the language is a dropdown value, the proficiency fields only say "Overall", etc.
  const LANGUAGE_LEVEL_RE = /^(?:overall|comprehension|reading|speaking|writing|spoken|verbal|oral|proficiency|fluency)\b/i;
  const FLUENT_RE = /\bfluent in this language\b/i;
  const languageSkills = (profile) => (Array.isArray(profile && profile.languageSkills) ? profile.languageSkills.filter((entry) => entry && T(entry.name)) : []);
  const languageEntry = (profile, name) => languageSkills(profile).find((entry) => T(entry.name).toLowerCase() === T(name).toLowerCase());

  const LEVEL_PREFERENCE = {
    native: [/native|bilingual|mother/, /fluent/, /advanced|expert|proficient/],
    fluent: [/fluent/, /native|bilingual/, /advanced|expert|proficient/],
    advanced: [/advanced|expert|proficient/, /fluent/],
    intermediate: [/intermediate|conversational|working/],
    beginner: [/beginner|basic|elementary|novice/],
  };

  function pickLevel(options, level) {
    const wanted = LEVEL_PREFERENCE[T(level).toLowerCase()];
    if (!wanted) return -1;
    for (const re of wanted) {
      const index = options.findIndex((text) => text && !/^(?:select|choose|please select|--)/i.test(text) && re.test(text.toLowerCase()));
      if (index >= 0) return index;
    }
    return -1;
  }

  // Free-text answer for a key, or undefined when the profile has nothing safe to say.
  function textAnswer(key, profile) {
    const value = textValues(key, profile || {});
    return typeof value === "string" && T(value) ? T(value) : undefined;
  }

  // The profile's phone as the ten national digits: "+91 98765 43210", "919876543210" and "09876543210" all become 9876543210. A
  // ten-digit number is never trimmed, even when it happens to start with 91.
  function nationalPhone(profile) {
    const digits = String((profile && profile.phone) ?? "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
    return digits;
  }

  // What to type in a phone number box. Beside a separate country-code picker (India +91 is chosen there) it is the national digits
  // only; a lone international box that asks for a "+" gets the country code too.
  function phoneValue(profile, { separateCode = false, placeholder = "", maxLength = 0 } = {}) {
    const national = nationalPhone(profile);
    if (!national) return "";
    if (separateCode) return national;
    return /^\+/.test(T(placeholder)) || maxLength >= 13 ? `${T(profile.phoneCountryCode) || "+91"}${national}` : national;
  }

  const INTERESTED_RE = /^(?:yes[,.\s-]*)?(?:i['’]?m|i am)\s+interested\b/i;
  const NOT_INTERESTED_RE = /not interested|uninterested/i;

  const SOURCE_CHROME_RE = /^(?:[-–—.]+|[←‹❮]|(?:please )?(?:select|choose)\b|search(?:\s+(?:for|options|results)\b|[.:…]*$)|(?:go )?back\b|no (?:options|results)|loading\b)/i;
  const isSourceOption = (text) => !!T(text) && !SOURCE_CHROME_RE.test(T(text)) && !isNavigationText(text);
  const isReferralDetail = (text) => (/\b(?:referr(?:er|ing|al)|referred (?:you|by)|who referred)\b/i.test(text)
    && /\b(?:name|e-?mail|phone|contact|id|who|details|code)\b/i.test(text)) ||
    /\bif (?:you (?:selected|chose) )?["'“]?other\b.*\b(?:specify|enter|provide|explain|website|name)\b/i.test(text);

  // India (+91) in a phone country-code list: "India (+91)", "+91 India", "IN +91", "+91", or a bare "India".
  const hasDialCode91 = (text) => /(?:^|[^\d])\+?91(?!\d)/.test(text);
  const isIndiaPhoneCode = (text) => (/\bindia\b/i.test(text) && hasDialCode91(text)) || /^(?:in|ind)?\s*\(?\+?91\)?$/i.test(text);
  const isBareIndia = (text) => /^india$/i.test(text);

  const compact = (value) => T(value).toLowerCase().replace(/[^a-z0-9]+/g, "");

  // A question label as the panel should show it: no "*", "(required)", "Required field" or "(optional)", and no label that a
  // page repeats twice ("Sex Sex"). required says whether a marker was there.
  const REQUIRED_MARK_RE = /(?:\s*\*+|\s*\((?:required|mandatory)\)|\s+required(?: field)?)\s*$/i;
  function tidyLabel(raw) {
    let text = T(raw), required = false;
    for (let guard = 0; guard < 4; guard++) {
      if (/^(?:\*+|required(?: field)?|\(?(?:optional)\)?)$/i.test(text)) return { text: "", required: required || !/optional/i.test(text) };
      const next = text.replace(REQUIRED_MARK_RE, "").trim();
      if (next === text) break;
      required = true;
      text = next;
    }
    text = text.replace(/\s*\((?:optional)\)\s*$/i, "").trim();
    const twice = /^(.{2,}?)\s+\1$/i.exec(text);
    return { text: twice ? twice[1] : text, required };
  }

  // ---------- Work authorization depends on the job's country ----------
  // "Legal right to work" / "work permit or visa" answers describe India. They are given only for a posting confirmed in the private
  // profile or one whose location reads as India; for another or an unknown country, strict pages (Greenhouse, employer-scoped
  // ones) leave both questions for the user, even when a generic rule would otherwise answer them.
  const INDIA_PLACE_RE = /\bindia\b|\b(?:bengaluru|bangalore|hyderabad|pune|mumbai|noida|gurugram|gurgaon|chennai|new delhi|delhi|kolkata|ahmedabad|jaipur|chandigarh|kochi|coimbatore|indore)\b/i;
  const ABROAD_RE = /\b(?:united states|usa|u\.s\.a?|canada|united kingdom|england|scotland|ireland|germany|france|netherlands|spain|italy|poland|sweden|switzerland|israel|singapore|australia|new zealand|japan|china|hong kong|korea|brazil|mexico|uae|united arab emirates|dubai|saudi arabia|emea|apac|americas?|san jose|san francisco|seattle|new york|london|toronto|vancouver|sydney|dublin|berlin|paris|amsterdam)\b|\bremote\W+(?:us|usa|eu|uk)\b/i;
  function postingCountry(text) {
    const value = T(text);
    if (!value) return "unknown";
    const india = INDIA_PLACE_RE.test(value), abroad = ABROAD_RE.test(value);
    return india && !abroad ? "india" : abroad && !india ? "other" : "unknown";
  }
  const isConfirmedIndiaPosting = (answers, url) => (Array.isArray(answers && answers.indiaPostings) ? answers.indiaPostings : [])
    .map((entry) => T(entry).toLowerCase()).filter((entry) => entry.length >= 8).some((entry) => T(url).toLowerCase().includes(entry));
  function workAuthPolicy({ strict, answers, url, evidence }) {
    if (isConfirmedIndiaPosting(answers, url)) return true;
    const country = postingCountry(evidence);
    if (country === "india") return true;
    if (country === "other") return false;
    return !strict;
  }

  // ---------- Employer-scoped answers ----------
  // Questions the generic rules refuse (salary, notice period, gender, ...) are answered only for an employer the user listed in the
  // private profile (profile.employerAnswers[].answers), only on that employer's own pages, and only with the value given there.
  const SCOPED_NEVER_RE = /\bpan\b|aadhaar|aadhar|passport|\bssn\b|national id|tax id|password|\botp\b|date of birth|\bdob\b/i;
  // Order matters: the first match wins, so the narrow compensation parts come before the general ones.
  const SCOPED_QUESTIONS = [
    ["automatedConsent", /automat\w*.{0,50}recruit|recruit\w*.{0,50}automat|talent ?hub.{0,60}consent|\b(?:ai|artificial intelligence|automated)\b.{0,100}\b(?:application|applicant|candidate)s?\b|\b(?:application|applicant|candidate)s?\b.{0,100}\b(?:ai|artificial intelligence|automated (?:tool|system|process|decision)\w*)\b/i],
    ["smsConsent", /\b(?:sms|text messag\w*|text alerts?)\b/i],
    ["requiresSponsorship", /\bsponsor\w*|\b(?:visa|work permit|immigration)\s+(?:support|assistance)|\bassistance\b.{0,40}\b(?:visa|work permit|immigration)\b/i],
    ["identityVerification", /\bidentity\b.{0,80}\b(?:verif\w*|hire|hiring|onboard\w*)\b|\bverif\w*\b.{0,40}\bidentity\b/i],
    ["eligibleToWork", /\b(?:legally|lawfully)\b.{0,30}\b(?:eligible|authori[sz]ed|permitted|entitled)\b.{0,20}\bwork\b|\b(?:eligible|authori[sz]ed|permitted)\s+to\s+work\b/i],
    ["governmentOfficial", /government.{0,100}(?:employee|official)|(?:employee|official).{0,80}government|procurement.{0,80}(?:government|contract)|contract award/i],
    ["preferredLocation", /(?:preferred|desired|choice of|preference(?:s)? (?:for|of))\s+(?:work(?:ing)?\s+|job\s+|office\s+)?(?:location|city|base)|location preference/i],
    ["currentLocation", /^\W*current(?:ly)?\s+(?:location|city)\b|^\W*where are you (?:currently )?(?:based|located)/i],
    ["currentUnvested", /\b(?:unvested|rsus?|esops?|stock options?)\b/i],
    ["currentVariable", /\b(?:current|present|existing|last drawn)\b.{0,25}\bvariable\b/i],
    ["currentSalary", /\bcurrent\b.{0,25}(?:salary|ctc|compensation|remuneration|pay)\b|\bpresent\b.{0,15}(?:salary|ctc)\b/i],
    ["expectedSalary", /\bexpected\b.{0,25}(?:salary|ctc|compensation|remuneration|pay)\b|salary expectations?/i],
    ["noticePeriod", /\bnotice\b|how soon.{0,20}join|earliest.{0,20}(?:join|start)/i],
    ["knowsAssociate", /\b(?:connected|related|known|acquainted|friends?)\b.{0,20}\b(?:to|with)\b.{0,30}\b(?:associates?|employees?|staff|colleagues?)\b/i],
    ["otherOffer", /\bother\b.{0,20}\boffers?\b|\boffers? in hand\b/i],
    ["priorAssociation", /(?:earlier|previous(?:ly)?|prior|past|formerly)\s+(?:been\s+)?(?:association|associated|employment|employed|worked|engaged)\b|\bever\s+(?:been\s+)?(?:associated|employed|worked)\b|\b(?:worked|employed|associated)\b.{0,30}\b(?:earlier|before|previously|in the past)\b/i],
    ["qualification", /\bqualification\b|highest (?:level of )?education|education(?:al)? level/i],
    ["experienceBand", /(?:general|total|overall|work(?:ing)?|professional|relevant)\s+(?:work\s+)?experience|years of experience/i],
    ["gender", /^\W*(?:gender|sex)\b/i],
    ["website", /^\W*(?:personal\s+)?(?:website|web site)\W*$/i],
  ];
  // These optional profile choices apply across employers. Match the first two by their opening words;
  // for the others keep the meaning and polarity of the Yes/No question, not just a keyword.
  const SCREENING_QUESTIONS = [
    ["employerHistory", /^are you (?:now|currently)(?: employed)? or have you previously been employed\b/],
    ["relativesAtEmployer", /^(?:do you have (?:any )?|are any of your )(?:relatives?|family members?) (?:who (?:are )?)?(?:currently )?(?:employed by|working (?:for|at)|work (?:for|at))\b/],
    ["jobLocationEligibility", /^(?:are you (?:legally |lawfully )?(?:eligible|authori[sz]ed)|do you have the legal right) to work in (?:this|the) (?:country|(?:job |work )?location)(?: (?:where|in which) (?:this|the) (?:job|position|role) is (?:located|based)| (?:of|for) (?:this|the) (?:job|position|role))?$/],
    ["futureSponsorship", /^(?=will you\b|.*\bin the future\b)(?:will|do) you (?:(?:now or )?in the future )?(?:require|need) (?:(?:a work permit visa or additional|work|employer|employment|visa) )?sponsorship(?: (?:or assistance )?to work in (?:this|the) (?:country|location)| for (?:an? )?(?:employment|work) visa(?: status)?)?(?: (?:now or )?in the future)?$/],
    ["applicationAccommodation", /^(?:do you (?:have (?:the |a )?need for|need|require)|will you (?:need|require)) (?:(?:any|a|an) )?(?:(?:special|reasonable) )?accommodations? (?:during|for|in|to complete) (?:the |this |our )?(?:job )?application(?: process)?$/],
    ["over18", /^are you (?:(?:at least|over|above|older than) (?:the age of )?(?:18|eighteen)(?: years?(?: old| of age)?)?|(?:18|eighteen)(?: years?(?: old| of age)?)? or (?:older|over|above))$/],
  ];
  // A suffix can name any employer (including a bank or a healthcare company), but not a second question or consent.
  const SCREENING_FOLLOWUP_RE = /\b(?:do|did|have|are|will|would|can|could) you\b|\b(?:consent|agree|acknowledge|certify|authori[sz]e|background check|disability|medical condition)\b/;
  const THIRD_PARTY_RE = /\b(?:competitors?|vendors?|government official|public official)\b/;
  const SCREENING_KEYS = new Set(SCREENING_QUESTIONS.map(([key]) => key));
  const SCOPED_KEYS = new Set([...SCREENING_KEYS, ...SCOPED_QUESTIONS.map(([key]) => key)]);
  const SALARY_KEYS = new Set(["currentSalary", "currentVariable", "currentUnvested", "expectedSalary"]);
  // Free-text fields we can type these into. A qualification or experience band is a pick-list answer, never typed.
  const TEXT_SCOPED = new Set(["preferredLocation", "currentLocation", "noticePeriod", "website", ...SALARY_KEYS]);
  // An annual rupee figure only: never monthly/hourly pay, another currency, or a lakh/thousand-style unit.
  const salaryLabelOk = (text) => !/month|\bpm\b|\bp\.?m\.?\b|week|daily|hourly|per hour|\blpa\b|lakh|\blacs?\b|crore|thousand|million|\bk\b|usd|eur|gbp|cad|aud|sgd|aed|chf|jpy|[$€£¥]/i.test(text);
  // A different compensation part from the one the answer is for ("Expected variable pay" must not get the expected CTC).
  const OTHER_PAY_PART_RE = /variable|bonus|incentive|unvested|rsu|esop|stock|equity|retention|joining|\btotal\b/i;

  // The private answers that belong to this page's employer, or null. The host alone (every SmartRecruiters company, say) is never
  // enough: the URL path or the job's company must name the employer, so one employer's values never reach another's form.
  function scopedAnswers(profile, page) {
    const list = Array.isArray(profile && profile.employerAnswers) ? profile.employerAnswers : [];
    const host = T(page && page.host).toLowerCase();
    const path = T(page && page.path).toLowerCase();
    const hay = compact(`${T(page && page.company)} ${host}${path}`);
    for (const entry of list) {
      const match = (entry && entry.match) || {};
      if (!entry || !entry.answers || typeof entry.answers !== "object") continue;
      const wantHost = T(match.host).toLowerCase();
      if (wantHost && !(host === wantHost || host.endsWith(`.${wantHost}`))) continue;
      // A tenant label ("acme" in acme.wd5.myworkdayjobs.com) pins a shared platform host to one employer.
      const wantLabel = T(match.hostLabel).toLowerCase();
      if (wantLabel && !host.split(".").includes(wantLabel)) continue;
      const byPath = !!T(match.path) && path.includes(T(match.path).toLowerCase());
      const byCompany = compact(match.company).length >= 3 && hay.includes(compact(match.company));
      if (byPath || byCompany) return entry.answers;
    }
    return null;
  }

  // Employer-specific answers override ordinary defaults. Opt-in screening choices have their own narrower keys.
  const DEFAULT_KEYS = new Set(["currentSalary", "expectedSalary", "noticePeriod", "experienceBand"]);
  function pageAnswers(profile, scoped) {
    const given = profile && profile.defaultAnswers && typeof profile.defaultAnswers === "object" ? profile.defaultAnswers : {};
    const merged = {};
    for (const key of DEFAULT_KEYS) if (T(given[key])) merged[key] = given[key];
    for (const [key, value] of Object.entries(scoped || {})) if (T(value) && !SCREENING_KEYS.has(key)) merged[key] = value;
    for (const key of SCREENING_KEYS) {
      const answer = profile?.screeningAnswers?.[key];
      if (typeof answer === "string" && /^(yes|no)$/i.test(T(answer))) merged[key] = T(answer);
    }
    return Object.keys(merged).length ? merged : null;
  }

  // undefined keeps the existing rules; null deliberately stops them from answering a compound question.
  function screeningKey(label, answers, employerHints = []) {
    if (!answers || !label || SCOPED_NEVER_RE.test(label)) return undefined;
    const question = wordsOf(tidyLabel(label).text).replace(/^(?:select one|yes|no) | (?:select one|yes|no)$/g, "");
    if (answers.jobLocationEligibility && /\b(?:not|ineligible|unauthori[sz]ed)\b.*\bwork\b/.test(question) && /\beligib|\bauthori[sz]|\bineligible|\bunauthori[sz]/.test(question)) return null;
    if (answers.employerHistory && /^have you (?:(?:ever|previously) )?been employed\b/.test(question)) {
      const by = /^have you (?:(?:ever|previously) )?been employed by (.+?)(?: previously| before| in the past)?$/.exec(question);
      if (!by || SCREENING_FOLLOWUP_RE.test(by[1]) || THIRD_PARTY_RE.test(by[1])) return null;
      const company = compact(by[1].replace(/\b(?:inc|corp|ltd|llc|limited)$/, ""));
      return /^(?:us|(?:our|this|the) (?:company|organi[sz]ation))$/.test(by[1]) ||
        (company.length >= 3 && employerHints.some(hint => compact(hint).includes(company))) ? "employerHistory" : null;
    }
    for (const [key, re] of SCREENING_QUESTIONS) {
      const match = answers[key] && re.exec(question);
      if (!match) continue;
      const tail = question.slice(match[0].length);
      if (SCREENING_FOLLOWUP_RE.test(tail)) return null;
      if (!THIRD_PARTY_RE.test(tail)) return key;
    }
    return undefined;
  }

  function classifyScoped(label, answers) {
    const text = T(label);
    if (!answers || !text || text.length > 700 || SCOPED_NEVER_RE.test(text)) return null;
    for (const [key, re] of SCOPED_QUESTIONS) {
      if (!re.test(text)) continue;
      if (!T(answers[key])) return null;
      if (key === "smsConsent" && /\b(?:phone|mobile|cell|number)\b/i.test(text) && !/\b(?:consent|opt|receive|agree|contact|messages?)\b/i.test(text)) return null;
      if (SALARY_KEYS.has(key) && !salaryLabelOk(text)) return null;
      if ((key === "currentVariable" || key === "currentUnvested") && /expect|desired|target|propos/i.test(text)) return null;
      if ((key === "currentSalary" || key === "expectedSalary") && OTHER_PAY_PART_RE.test(text)) return null;
      return key;
    }
    return null;
  }

  const wordsOf = (value) => T(value).toLowerCase().replace(/[–—−]/g, "-").replace(/(\d)\s+to\s+(\d)/g, "$1-$2").replace(/bengaluru/g, "bangalore").replace(/gurugram/g, "gurgaon").split(/[^a-z0-9]+/).filter(Boolean).join(" ");
  const canonChoice = (value) => wordsOf(value).replace(/ /g, "");
  const isPlaceholderOption = (text) => !text || /^(?:select|choose|please select|--)/i.test(text);

  // The option that is exactly the given answer (ignoring case, spacing, dashes and Bengaluru/Bangalore), or -1. Never a partial
  // figure or range, and never "Female" for "Male": a looser match is only made on whole words and only when it is unique.
  function scopedChoice(options, value) {
    const opts = options.map(T);
    const wanted = canonChoice(value);
    if (!wanted) return -1;
    const exact = opts.findIndex((text) => !isPlaceholderOption(text) && canonChoice(text) === wanted);
    if (exact >= 0) return exact;
    if (/^(?:yes|no)$/i.test(T(value))) {
      const re = new RegExp(`^${T(value)}\\b`, "i");
      return opts.findIndex((text) => !isPlaceholderOption(text) && re.test(text));
    }
    if (!/[a-z]{4,}/.test(wanted) || /^\d/.test(wanted)) return -1;
    const phrase = ` ${wordsOf(value)} `;
    const hits = opts.map((text, index) => (!isPlaceholderOption(text) && ` ${wordsOf(text)} `.includes(phrase) ? index : -1)).filter((index) => index >= 0);
    return hits.length === 1 ? hits[0] : -1;
  }

  // The text to type for a scoped key; salary parts are bare digits ("2,100,000" and "INR 2100000" both become 2100000).
  function scopedText(key, answers) {
    if (!answers || !TEXT_SCOPED.has(key)) return undefined;
    const value = T(answers[key]);
    if (!value) return undefined;
    if (SALARY_KEYS.has(key)) { const digits = value.replace(/^INR\b|^₹|^Rs\.?/i, "").replace(/[,\s]/g, ""); return /^\d+$/.test(digits) ? digits : undefined; }
    return value;
  }

  // ---------- Workday My Experience: fix what the resume parser got wrong ----------
  const workHistory = (profile) => (Array.isArray(profile && profile.workHistory) ? profile.workHistory.filter((entry) => entry && T(entry.company) && T(entry.title)) : []);
  const employerNames = (entry) => [entry.company, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].map(compact).filter((name) => name.length >= 3);

  // The resume entry a Workday work block is about, found by role, employer and start date, never by position. -1 if none or ambiguous.
  function matchWorkEntry(fields, profile) {
    const history = workHistory(profile);
    const title = compact(fields.title), company = compact(fields.company), start = T(fields.start);
    const scores = history.map((entry) => {
      let score = 0;
      if (title && title === compact(entry.title)) score += 3;
      if (company && employerNames(entry).some((name) => company === name || (name.length >= 4 && company.includes(name)))) score += 3;
      if (start && start === T(entry.from)) score += 1;
      return score;
    });
    const best = Math.max(0, ...scores);
    if (best < 3) return -1;
    const winners = scores.flatMap((score, index) => (score === best ? [index] : []));
    return winners.length === 1 ? winners[0] : -1;
  }

  // The home address (or part of it) in a work-location field, which is a city, not a street.
  function looksLikeHomeAddress(text, profile) {
    const now = compact(text);
    if (!now) return false;
    const home = [profile.address, profile.addressLine1].map(compact).filter((part) => part.length >= 5);
    if (home.some((part) => now.includes(part))) return true;
    if (T(profile.postalCode) && now.includes(compact(profile.postalCode))) return true;
    return /\b(?:sector|plot|flat|house|street|block|colony|apartment|apt)\b|\bgolf\b/i.test(T(text)) && T(text).split(/[,\s]+/).length > 2;
  }

  // Parser debris in a company field: other employers the bullets mention ("Foobank, Barfin") or a list of names.
  function companyNeedsFix(current, entry, profile) {
    const now = T(current);
    if (!now) return true;
    const target = T(entry.company);
    if (compact(now) === compact(target)) return now !== target;
    if (compact(now).includes(compact(target))) return false;
    const noise = (Array.isArray(profile.parserNoise) ? profile.parserNoise : []).map(T).filter(Boolean);
    if (noise.some((token) => new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(now))) return true;
    return /[,;&/]|\band\b/i.test(now);
  }

  function locationNeedsFix(current, entry, profile) {
    const now = T(current);
    if (!now) return true;
    if (compact(now) === compact(entry.location)) return false;
    return looksLikeHomeAddress(now, profile);
  }

  // A resume section heading that leaked into a role description ("... feedback. PROJECTS ...").
  const LEAKED_HEADING_RE = /\b(?:PROJECTS?|EDUCATION|SKILLS|TECHNICAL SKILLS|CERTIFICATIONS?|ACHIEVEMENTS?|INTERNSHIPS?|SUMMARY)\b/;
  const descriptionNeedsFix = (current) => !T(current) || LEAKED_HEADING_RE.test(String(current));

  // "I currently work here" against the resume. The user decides; the extension only reports a conflict.
  function statusConflict(entry, checked) {
    if (entry.current === false && checked) return `"I currently work here" is checked but your resume says this role ended ${T(entry.to) || "earlier"}`;
    if (entry.current === true && !checked) return `"I currently work here" is not checked but your resume says this role is current`;
    return "";
  }

  const splitDate = (value) => { const m = /^(\d{1,2})\s*\/\s*(\d{4})$/.exec(T(value)); return m ? { month: m[1].padStart(2, "0"), year: m[2] } : null; };

  const educationEntry = (profile) => (Array.isArray(profile && profile.education) && profile.education[0] && T(profile.education[0].school) ? profile.education[0] : null);
  const levenshtein = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]; row[0] = i;
      for (let j = 1; j <= b.length; j++) { const keep = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = keep; }
    }
    return row[b.length];
  };
  const isSameSchool = (current, target) => { const a = compact(current), b = compact(target); return !!a && !!b && (a === b || levenshtein(a, b) <= 3); };
  // The corrected school name when the parsed one is a spacing or typo variant of the resume's; "" otherwise (blank is filled elsewhere).
  function schoolFix(current, profile) {
    const edu = educationEntry(profile);
    if (!edu || !T(current)) return "";
    const parsed = Array.isArray(edu.parsedSchoolAliases) && edu.parsedSchoolAliases.some(alias => compact(alias) === compact(current));
    return (parsed || isSameSchool(current, edu.school)) && T(current) !== T(edu.school) ? T(edu.school) : "";
  }

  // Education 1's school typeahead uses applicant-specific search and confirmed option labels from the private profile.
  function schoolSearch(profile) {
    const edu = educationEntry(profile);
    return { search: edu ? T(edu.searchText) : "", option: edu ? T(edu.optionText) : "" };
  }
  function exactEducationChoice(options, names) {
    for (const name of names.filter(Boolean)) {
      const hits = options.flatMap((text, i) => T(text).toLowerCase() === T(name).toLowerCase() ? [i] : []);
      if (hits.length) return hits.length === 1 ? hits[0] : -1;
    }
    return -1;
  }
  function schoolChoice(options, profile) {
    const edu = educationEntry(profile);
    return edu ? exactEducationChoice(options, [edu.school, edu.optionText, ...(Array.isArray(edu.optionTextAliases) ? edu.optionTextAliases : [])]) : -1;
  }

  // Whether the one-degree resume means Education 2 should go, and why not when it should not.
  // Rows must be consecutively numbered; only the original second row is eligible.
  function planEducationDelete(rows, profile) {
    const edu = educationEntry(profile);
    if (!edu || (profile.education || []).length !== 1 || rows.length < 2) return { remove: 0, flag: "" };
    if (rows.some((row, i) => row.n !== i + 1)) return { remove: 0, flag: "Education entries are not clearly numbered; remove the extra one yourself" };
    if (!T(rows[0].school)) return { remove: 0, flag: "" };
    if (!isSameSchool(rows[0].school, edu.school) && schoolChoice([rows[0].school], profile) !== 0) return { remove: 0, flag: "Education 1 is not the degree on your resume; I left Education 2 alone" };
    return { remove: 2, flag: "" };
  }

  // Only a plain Delete/Remove control, and only the one for the education entry in question.
  function isEducationDeleteControl(text, n) {
    const m = /^(?:delete|remove)(?:\s+(?:this\s+)?education(?:\s+(\d+))?)?$/i.exec(T(text));
    return !!m && (m[1] === undefined || Number(m[1]) === n);
  }
  // Same for a Languages row: a bare Delete/Remove, or one that names Languages (and this row's number).
  function isLanguageDeleteControl(text, n) {
    const m = /^(?:delete|remove)(?:\s+(?:this\s+)?languages?(?:\s+(\d+))?)?$/i.exec(T(text));
    return !!m && (m[1] === undefined || Number(m[1]) === n);
  }

  // Degree level of an option or an answer: "B.Tech", "Bachelors" and "Bachelor's or Equivalent First-Degree (ISCED 6: BA, BSc, ...)"
  // are all a bachelor's; a master's or doctorate is never one, whatever abbreviations its list entry mentions.
  function degreeLevel(value) {
    const text = T(value).toLowerCase().replace(/[’']/g, "");
    if (/\b(?:doctor\w*|ph\.?\s?d|dphil)\b|isced ?8/.test(text)) return "doctorate";
    if (/\b(?:master\w*|m\.?\s?tech|mba|post[- ]?graduate)\b|isced ?7/.test(text)) return "master";
    if (/\b(?:bachelor\w*|b\.?\s?tech|b\.\s?e|b\.?\s?sc|beng|under[- ]?graduate|first[- ]degree)\b|isced ?6/.test(text)) return "bachelor";
    return "";
  }
  // The one option that is the same degree level as the resume's degree, or -1 (several fit and none is clearly the one, or none does).
  function degreeChoice(options, profile) {
    const entry = educationEntry(profile) || {};
    const own = T(entry.degree) || T(profile && profile.degree);
    const level = degreeLevel(own);
    if (!level) return -1;
    const fits = options.map((text, index) => (text && !/^(?:select|choose|please select|--)/i.test(text) && degreeLevel(text) === level ? index : -1)).filter((index) => index >= 0);
    if (fits.length === 1) return fits[0];
    const exact = fits.filter((index) => [entry.degree, profile.degree].some((name) => T(name) && options[index].toLowerCase() === T(name).toLowerCase()));
    if (exact.length === 1) return exact[0];
    const first = fits.filter((index) => /first[- ]degree|isced ?6/i.test(options[index]));
    return first.length === 1 ? first[0] : -1;
  }

  // Index of the option to pick from a choice list, or -1 to leave the question for the user.
  function chooseOption(options, key, profile, label = "", ctx = {}) {
    const opts = options.map(T);
    const find = (test) => opts.findIndex((text, index) => text && !/^(?:select|choose|please select|--)/i.test(text) && test(text, index));
    if (key === "hearAbout") return opts.findIndex(isSourceOption);
    if (SCREENING_KEYS.has(key)) {
      const answer = T(ctx.scoped?.[key]).toLowerCase();
      return /^(yes|no)$/.test(answer) ? find(text => text.toLowerCase() === answer) : -1;
    }
    const interested = find((text) => INTERESTED_RE.test(text) && !NOT_INTERESTED_RE.test(text));
    if (interested >= 0) return interested;

    const yes = () => find((text) => /^yes\b/i.test(text));
    const no = () => find((text) => /^no\b/i.test(text));
    if (SCOPED_KEYS.has(key)) return ctx.scoped && ctx.scoped[key] ? scopedChoice(opts, ctx.scoped[key]) : -1;
    if ((key === "needsSponsorship" || key === "authorizedToWork") && ctx.workAuth === false) return -1;
    if (key === "otherOpenings") return yes();
    if (key === "languageProficiency") return pickLevel(opts, ctx.level);
    if (key === "workedForCompany") {
      const employers = [profile.currentCompany, ...(Array.isArray(profile.employers) ? profile.employers : [])].map((name) => T(name).toLowerCase()).filter(Boolean);
      if (employers.some((name) => T(label).toLowerCase().includes(name))) return -1;
      // "Have you worked with us before?" names no employer; the site or job it belongs to must not be one the user has worked for.
      const hints = (ctx.hints || []).map(compact);
      return employers.map(compact).some((name) => name.length >= 3 && hints.some((hint) => hint.includes(name))) ? -1 : no();
    }
    if (key === "needsSponsorship") return profile.requiresSponsorship ? yes() : no();
    if (key === "authorizedToWork") return profile.authorizedToWorkInIndia ? yes() : no();
    if (key === "citizenship" || key === "nationality") {
      const direct = find((text) => /india/i.test(text));
      if (direct >= 0) return direct;
      return /india/i.test(label) && yes() >= 0 ? yes() : -1;
    }
    if (key === "phoneCode") {
      const india = find(isIndiaPhoneCode);
      return india >= 0 ? india : find(isBareIndia);
    }
    if (key === "university" && schoolSearch(profile).option) return schoolChoice(opts, profile);
    const edu = educationEntry(profile);
    if (ctx.education && key === "fieldOfStudy" && edu?.fieldOfStudyOption) return exactEducationChoice(opts, [edu.fieldOfStudyOption, edu.fieldOfStudy]);
    if (key === "degree") {
      const level = degreeChoice(opts, profile);
      if (level >= 0 || (ctx.education && edu?.degree)) return level;
    }
    const wanted = textAnswer(key, profile);
    if (!wanted || !["country", "state", "city", "degree", "fieldOfStudy", "university", "graduationYear", "educationStartYear", "experience", "phoneType"].includes(key)) return -1;
    const lower = wanted.toLowerCase();
    const exact = find((text) => text.toLowerCase() === lower);
    if (exact >= 0) return exact;
    // "Noida, Uttar Pradesh, India" is the city Noida; "Noida Extension, India" only contains it. Among cities of the same name, the
    // one in the profile's state or country wins.
    const isHead = (text) => text.split(/[,(]/)[0].trim().toLowerCase() === lower;
    const region = key === "city" ? [profile.state, profile.country].map((value) => T(value).toLowerCase()).filter(Boolean) : [];
    const inRegion = region.length ? find((text) => isHead(text) && region.some((part) => text.toLowerCase().includes(part))) : -1;
    const head = inRegion >= 0 ? inRegion : find(isHead);
    return head >= 0 ? head : find((text) => text.toLowerCase().includes(lower));
  }

  // True when a control moves an application forward, so automation must not click it.
  function isNavigationText(text) { return NAV_RE.test(T(text)); }

  // True for any control text the assistant must never click. A bare "Apply" entry button is the only nav-like text it may click.
  function isForbiddenClick(text) {
    const clean = T(text);
    return FORBIDDEN_RE.test(clean) || (NAV_RE.test(clean) && !APPLY_ENTRY_RE.test(clean));
  }

  // The job page's entry button ("Apply", "Apply now", "Apply for this job"), never "Apply Manually" / "Easy Apply" / "Apply with LinkedIn".
  const APPLY_ENTRY_RE = /^(?:apply|apply now|apply here|apply (?:for|to) (?:this|the) (?:job|role|position|opening))(?:\s*[↗→»>]+)?$/i;
  function isApplyEntryText(text) { return APPLY_ENTRY_RE.test(T(text)) && !FORBIDDEN_RE.test(T(text)); }

  // Workday tags the job page's Apply button data-automation-id="adventureButton"; it opens "Start Your Application".
  function isWorkdayApplyEntry(text, automationId) {
    const clean = T(text);
    if (FORBIDDEN_RE.test(clean)) return false;
    return automationId === "adventureButton" ? /^apply(?: now)?$/i.test(clean) : /^apply$/i.test(clean);
  }

  // The second deliberate exception: Workday's "Start Your Application" dialog.
  function isWorkdayAutofillChoice(text, automationId) {
    const clean = T(text);
    if (/apply manually|last application/i.test(clean)) return false;
    return automationId === "autofillWithResume" || /^autofill with (?:my )?resume$/i.test(clean);
  }

  // The third: a SmartRecruiters posting's "I'm interested" call to action, which opens that posting's own application.
  // Exact text only, so "Refer a friend", share/social buttons and "Apply With <provider>" never match.
  const SR_INTERESTED_RE = /^(?:i['’]?m|i am)\s+interested(?:\s*[↗→»>]+)?$/i;
  const isSmartRecruitersHost = (host) => /(?:^|\.)smartrecruiters\.com$/i.test(String(host || ""));
  function isSmartRecruitersInterested(text) {
    const clean = T(text);
    return SR_INTERESTED_RE.test(clean) && !FORBIDDEN_RE.test(clean);
  }
  // A link for that CTA must stay on SmartRecruiters or the posting's own site; mail, phone and script links are never the CTA.
  function isSafeEntryHref(href, pageUrl) {
    if (!href) return true;
    try {
      const target = new URL(href, pageUrl), page = new URL(pageUrl);
      return /^https?:$/.test(target.protocol) && (target.origin === page.origin || isSmartRecruitersHost(target.hostname));
    } catch { return false; }
  }

  // A link click on the Job Radar page belongs to the tab it opens: same site as the job URL, within a few seconds.
  const NOTE_MAX_AGE_MS = 15000;
  function noteMatchesTab(note, tabUrl, now) {
    if (!note || !note.job || now - note.at > NOTE_MAX_AGE_MS) return false;
    if (!tabUrl || tabUrl === "about:blank") return true;
    try { return new URL(tabUrl).origin === new URL(note.job.url).origin; } catch { return false; }
  }

  // The employer site's own "it went through" page. Checked only on tabs tied to a Job Radar entry and with few inputs on screen.
  const SUBMITTED_RE = /\b(?:your application (?:has been|was) (?:successfully )?(?:submitted|received|sent)|application (?:successfully )?(?:submitted|received)|(?:we(?:'|’)?ve|we have) received your application|thank(?:s| you) for applying|successfully (?:applied|submitted)|you(?:'|’)?ve (?:successfully )?applied|you have (?:successfully )?applied)\b/i;
  const isSubmissionConfirmation = (text) => SUBMITTED_RE.test(T(text));

  const api = { T, NAV_RE, SENSITIVE_RE, isAmazonHost, isWorkdayHost, isRadarHost, hostOf, classify, textAnswer, chooseOption, isNavigationText, isForbiddenClick, isApplyEntryText, isWorkdayApplyEntry, isWorkdayAutofillChoice, isSmartRecruitersHost, isSmartRecruitersInterested, isSafeEntryHref, noteMatchesTab, isSourceOption, isReferralDetail, isIndiaPhoneCode, INTERESTED_RE, LANGUAGE_LEVEL_RE, FLUENT_RE, languageSkills, languageEntry, isSubmissionConfirmation,
    allowedQuestion, compact, degreeLevel, SCOPED_KEYS, TEXT_SCOPED, scopedAnswers, pageAnswers, screeningKey, classifyScoped, scopedChoice, scopedText, nationalPhone, phoneValue,
    isGreenhouseHost, tidyLabel, postingCountry, isConfirmedIndiaPosting, workAuthPolicy,
    workHistory, matchWorkEntry, looksLikeHomeAddress, companyNeedsFix, locationNeedsFix, descriptionNeedsFix, statusConflict, splitDate,
    educationEntry, schoolSearch, schoolChoice, schoolFix, isSameSchool, planEducationDelete, isEducationDeleteControl, isLanguageDeleteControl };
  globalThis.JobApplyRules = api;
  if (typeof module !== "undefined") module.exports = api;
})();
