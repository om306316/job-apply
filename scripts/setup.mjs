// Copies your resume into the (git-ignored) extension data folder, seeds profile.json from the example,
// and records the file name employer sites should see (by default, your resume's own file name).
// Usage: npm run setup -- "C:\path\to\resume.pdf"
//        or set JOB_APPLY_RESUME to the resume path and run: npm run setup
// Optional: JOB_APPLY_UPLOAD_NAME overrides the file name employer sites see.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const data = join(dirname(fileURLToPath(import.meta.url)), "..", "extension", "data");
const resume = process.argv[2] || process.env.JOB_APPLY_RESUME || "";

if (!resume) {
  console.error('Usage: npm run setup -- "C:\\path\\to\\your resume.pdf"   (or set JOB_APPLY_RESUME)');
  process.exit(1);
}
if (!existsSync(resume)) { console.error(`Resume not found: ${resume}`); process.exit(1); }
// The name the employer site shows for the attached file.
const UPLOAD_NAME = process.env.JOB_APPLY_UPLOAD_NAME || basename(resume);

if (!existsSync(join(data, "profile.json"))) {
  copyFileSync(join(data, "profile.example.json"), join(data, "profile.json"));
  console.log("Created extension/data/profile.json from the example. Edit it with your details.");
}
copyFileSync(resume, join(data, "resume.pdf"));
console.log(`Copied ${basename(resume)} to extension/data/resume.pdf`);
const file = join(data, "profile.json");
const profile = JSON.parse(readFileSync(file, "utf8"));
if (profile.resumeFileName !== UPLOAD_NAME) {
  profile.resumeFileName = UPLOAD_NAME;
  writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`);
}
console.log(`Employer sites will see the file name ${UPLOAD_NAME}`);
