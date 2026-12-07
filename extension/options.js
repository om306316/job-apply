"use strict";
const $ = (id) => document.getElementById(id);
const say = (text) => { $("status").textContent = text; };

async function load() {
  const { profileOverride, resumeOverride } = await chrome.storage.local.get(["profileOverride", "resumeOverride"]);
  const profile = profileOverride || (await (await fetch("data/profile.json").catch(() => null))?.json().catch(() => null)) || await (await fetch("data/profile.example.json")).json();
  $("profile").value = JSON.stringify(profile, null, 2);
  $("resumeName").textContent = resumeOverride ? `Saved: ${resumeOverride.name}` : "Using data/resume.pdf if present";
}

$("save").addEventListener("click", async () => {
  try {
    await chrome.storage.local.set({ profileOverride: JSON.parse($("profile").value) });
    say("Profile saved.");
  } catch { say("That is not valid JSON."); }
});

$("reset").addEventListener("click", async () => {
  await chrome.storage.local.remove(["profileOverride", "resumeOverride"]);
  await load();
  say("Using the files from the extension folder.");
});

$("resume").addEventListener("change", async () => {
  const file = $("resume").files[0];
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await chrome.storage.local.set({ resumeOverride: { name: file.name, type: file.type || "application/pdf", base64: btoa(binary) } });
  $("resumeName").textContent = `Saved: ${file.name}`;
  say("Resume saved.");
});

load();
