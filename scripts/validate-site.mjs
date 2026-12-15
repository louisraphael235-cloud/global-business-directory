import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const ignored = new Set([".git", "node_modules", ".firebase"]);
const htmlFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) htmlFiles.push(full);
  }
}
walk(root);

const failures = [];
const warnings = [];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "gbd-inline-check-"));
let checkedScripts = 0;
let checkedLinks = 0;

function attribute(tag, name) {
  const pattern = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const match = tag.match(pattern);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
}
function isExternal(value) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value) ||
    value.startsWith("\${") || value.includes("{{") || value.includes("<%") ||
    /(?:[\'"`]\s*\+|\+\s*[\'"`])/.test(value);
}
function checkLocalReference(value, sourceFile) {
  const raw = value.trim();
  if (!raw || isExternal(raw)) return;
  let clean;
  try {
    clean = decodeURIComponent(raw.split(/[?#]/, 1)[0]);
  } catch {
    failures.push(path.relative(root, sourceFile) + ": malformed local URL " + raw);
    return;
  }
  if (!clean) return;
  let target = clean.startsWith("/") ? path.join(root, clean.slice(1)) : path.resolve(path.dirname(sourceFile), clean);
  if (clean.endsWith("/")) target = path.join(target, "index.html");
  if (!fs.existsSync(target)) {
    failures.push(path.relative(root, sourceFile) + ": missing local reference " + raw);
  } else {
    checkedLinks++;
  }
}

for (const file of htmlFiles) {
  const source = fs.readFileSync(file, "utf8");
  const relative = path.relative(root, file);
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match;
  let scriptNumber = 0;
  while ((match = scriptPattern.exec(source))) {
    const tag = match[1] || "";
    const body = match[2] || "";
    if (!body.trim() || /\bsrc\s*=/i.test(tag)) continue;
    const type = (attribute(tag, "type") || "text/javascript").toLowerCase();
    if (!["module", "text/javascript", "application/javascript"].includes(type)) continue;
    scriptNumber++;
    const ext = type === "module" ? ".mjs" : ".cjs";
    const tempFile = path.join(temp, "script-" + checkedScripts + ext);
    fs.writeFileSync(tempFile, body, "utf8");
    const result = spawnSync(process.execPath, ["--check", tempFile], { encoding: "utf8" });
    checkedScripts++;
    if (result.status !== 0) {
      failures.push(relative + " inline script " + scriptNumber + ": " + (result.stderr || result.stdout || "syntax check failed").trim());
    }
  }

  const tagPattern = /<(?:a|link|script|img|source|iframe|video|audio|form)\b[^>]*>/gi;
  while ((match = tagPattern.exec(source))) {
    const tag = match[0];
    const tagName = (tag.match(/^<([a-z]+)/i) || [])[1]?.toLowerCase() || "";
    const attributes = tagName === "form" ? ["action"] : ["href", "src", "poster"];
    for (const name of attributes) {
      const value = attribute(tag, name);
      if (value) checkLocalReference(value, file);
    }
  }
}

// Check the standalone module used by the clean rebuild.
const cleanApp = path.join(root, "clean-rebuild", "app.js");
if (fs.existsSync(cleanApp)) {
  const result = spawnSync(process.execPath, ["--check", cleanApp], { encoding: "utf8" });
  if (result.status !== 0) failures.push("clean-rebuild/app.js: " + (result.stderr || result.stdout || "syntax check failed").trim());
}
const firebasePath = path.join(root, "firebase.json");
if (fs.existsSync(firebasePath)) {
  try {
    const config = JSON.parse(fs.readFileSync(firebasePath, "utf8"));
    if (!config.firestore?.rules || !fs.existsSync(path.join(root, config.firestore.rules))) {
      warnings.push("Firestore rules are not configured in firebase.json or the configured rules file is missing. Review the Firebase Console rules before release.");
    }
  } catch (error) {
    failures.push("firebase.json is invalid JSON: " + error.message);
  }
}

fs.rmSync(temp, { recursive: true, force: true });
console.log("GBD static site check");
console.log("HTML pages scanned: " + htmlFiles.length);
console.log("Inline JavaScript blocks syntax-checked: " + checkedScripts);
console.log("Local links/assets checked: " + checkedLinks);
for (const warning of warnings) console.warn("WARNING: " + warning);
if (failures.length) {
  console.error("\nFound " + failures.length + " problem(s):");
  for (const failure of failures) console.error("- " + failure);
  process.exitCode = 1;
} else {
  console.log("No static HTML/JavaScript/link failures found.");
}
