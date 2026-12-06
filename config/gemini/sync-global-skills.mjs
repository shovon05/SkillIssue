#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const HOME = process.env.HOME;
const AGENTS_SKILLS_DIR = path.join(HOME, ".agents", "skills");
const LOCK_PATH = path.join(HOME, ".agents", ".skill-lock.json");
const CONFIG_SKILLS_DIR = path.join(HOME, ".gemini", "config", "skills");
const CATALOG_DIR = path.join(CONFIG_SKILLS_DIR, "global-skills-catalog");
const LIBRARY_DIR = path.join(CATALOG_DIR, "library");

function ensureRealDir(dirPath) {
  try {
    const st = fs.lstatSync(dirPath);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {
    // does not exist yet
  }
  fs.mkdirSync(dirPath, { recursive: true });
}

function copyDirClean(src, dst) {
  const realAgentsRoot = fs.realpathSync(AGENTS_SKILLS_DIR);
  const resolvedDst = path.resolve(dst);
  const resolvedConfig = path.resolve(CONFIG_SKILLS_DIR);
  if (!resolvedDst.startsWith(resolvedConfig + path.sep)) {
    throw new Error(`Refusing to write outside ${resolvedConfig}: ${resolvedDst}`);
  }
  if (fs.existsSync(dst)) {
    const st = fs.lstatSync(dst);
    if (st.isSymbolicLink() || fs.realpathSync(dst) === realAgentsRoot) {
      fs.rmSync(dst, { recursive: true, force: true });
    }
  }
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true, dereference: true });
}

function parseSkillMeta(skillMdPath) {
  const raw = fs.readFileSync(skillMdPath, "utf8").slice(0, 2000);
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = fmMatch ? fmMatch[1] : "";
  const descMatch = fm.match(/^description:\s*(.+)$/m);
  let desc = descMatch ? descMatch[1].trim() : "";
  if ((desc.startsWith('"') && desc.endsWith('"')) || (desc.startsWith("'") && desc.endsWith("'"))) {
    desc = desc.slice(1, -1);
  }
  return desc.replace(/\s+/g, " ").trim();
}

let lockSkills = {};
try {
  const lock = JSON.parse(fs.readFileSync(LOCK_PATH, "utf8"));
  lockSkills = lock.skills || {};
} catch {
  // ignore missing lockfile
}

ensureRealDir(CONFIG_SKILLS_DIR);
ensureRealDir(CATALOG_DIR);
ensureRealDir(LIBRARY_DIR);

if (!fs.existsSync(AGENTS_SKILLS_DIR)) {
  console.log("No ~/.agents/skills directory found; skipping sync.");
  process.exit(0);
}

const allEntries = fs
  .readdirSync(AGENTS_SKILLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("."))
  .map((d) => d.name)
  .sort();

const directSkills = [];
const catalogSkills = [];

for (const name of allEntries) {
  const skillMd = path.join(AGENTS_SKILLS_DIR, name, "SKILL.md");
  if (!fs.existsSync(skillMd)) continue;
  const srcRepo = lockSkills[name]?.source || "";
  if (srcRepo !== "G1Joshi/Agent-Skills" && directSkills.length < 25) {
    directSkills.push(name);
  } else {
    catalogSkills.push(name);
  }
}

// Sync direct skills (remove symlinks / stale dirs inside CONFIG_SKILLS_DIR only)
const expectedTopLevel = new Set(["global-skills-catalog", ...directSkills]);
for (const existing of fs.readdirSync(CONFIG_SKILLS_DIR)) {
  if (!expectedTopLevel.has(existing)) {
    fs.rmSync(path.join(CONFIG_SKILLS_DIR, existing), { recursive: true, force: true });
  }
}
for (const name of directSkills) {
  copyDirClean(path.join(AGENTS_SKILLS_DIR, name), path.join(CONFIG_SKILLS_DIR, name));
}

// Sync library skills inside LIBRARY_DIR only
const expectedLib = new Set(catalogSkills);
for (const existing of fs.readdirSync(LIBRARY_DIR)) {
  if (!expectedLib.has(existing)) {
    fs.rmSync(path.join(LIBRARY_DIR, existing), { recursive: true, force: true });
  }
}

const indexLines = [
  "# Global Skills Catalog Index",
  "",
  `Total catalog skills: ${catalogSkills.length} (plus ${directSkills.length} directly loaded skills).`,
  `Read any skill via \`view_file\` at \`${LIBRARY_DIR}/<name>/SKILL.md\`.`,
  "",
];
for (const name of catalogSkills) {
  const srcDir = path.join(AGENTS_SKILLS_DIR, name);
  const dstDir = path.join(LIBRARY_DIR, name);
  copyDirClean(srcDir, dstDir);
  const desc = parseSkillMeta(path.join(dstDir, "SKILL.md"));
  indexLines.push(`- **${name}**: ${desc}`);
}

fs.writeFileSync(path.join(CATALOG_DIR, "index.md"), indexLines.join("\n") + "\n", "utf8");

const skillMdContent = `---
name: global-skills-catalog
description: Universal catalog of ${catalogSkills.length}+ specialized technology, framework, database, cloud, DevOps, security, testing, and AI/ML skills installed globally on this machine. Use whenever a task involves any specific stack, tool, library, or domain not already covered by directly loaded skills.
---

# Global Skills Catalog

This machine has ${catalogSkills.length} specialized skills synced globally inside this skill's \`library/\` directory (alongside ${directSkills.length} always-loaded core skills in \`~/.gemini/config/skills/\`).

## How to Use

1. Check \`${CATALOG_DIR}/index.md\` (via \`view_file\` or \`batch_search\`) to find the skill(s) matching the task's tech stack (e.g., \`react\`, \`nextjs\`, \`postgresql\`, \`docker\`, \`rust\`, \`python\`, \`prisma\`, \`playwright\`, etc.).
2. Read \`${LIBRARY_DIR}/<skill-name>/SKILL.md\` using \`view_file\` BEFORE implementing or advising on that technology.
3. Apply the skill's patterns, best practices, and checklists to the task.
`;

fs.writeFileSync(path.join(CATALOG_DIR, "SKILL.md"), skillMdContent, "utf8");
console.log(`Synced ${directSkills.length} direct skills + ${catalogSkills.length} catalog skills.`);
