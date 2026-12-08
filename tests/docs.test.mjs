import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const DOC_FILES = [
  "README.md",
  "guides/zed-antigravity-agy-fast-setup.md",
  "guides/troubleshooting.md",
  "guides/storage-architecture.md",
  "guides/AGENTS.md",
  "guides/AGENTS.local.md",
  "guides/git-workflow-guide.md",
  "config/gemini/rules/agy-fast-routing.md",
];

const JSON_FILES = [
  "config/agents/.skill-lock.json",
  "config/gemini/agy-fast-cache-config.json",
  "config/gemini/antigravity-acp-settings.json",
  "config/zed/settings.json",
  "config/zed/context-servers-snippet.json",
  "plugins/agy-fast/plugin.json",
  "plugins/agy-fast/mcp_config.json",
  "plugins/agy-fast/hooks.json",
];

test("all relative markdown links in README and guides resolve to existing files", () => {
  for (const relDoc of DOC_FILES) {
    const absDoc = path.join(REPO_ROOT, relDoc);
    const content = fs.readFileSync(absDoc, "utf8");
    const linkRegex = /\[[^\]]+\]\(([^)]+)\)/g;
    let match;
    while ((match = linkRegex.exec(content)) !== null) {
      const target = match[1].trim();
      if (
        !target ||
        target.startsWith("#") ||
        target.startsWith("http://") ||
        target.startsWith("https://") ||
        target.startsWith("mailto:")
      ) {
        continue;
      }
      const cleanPath = target.split("#")[0];
      if (!cleanPath) continue;
      const resolved = path.resolve(path.dirname(absDoc), cleanPath);
      assert.ok(
        fs.existsSync(resolved),
        `Broken relative link in ${relDoc}: '${target}' -> '${resolved}'`,
      );
    }
  }
});

test("all config/plugin JSON files and JSON code blocks in docs parse cleanly", () => {
  for (const relJson of JSON_FILES) {
    const absJson = path.join(REPO_ROOT, relJson);
    const raw = fs.readFileSync(absJson, "utf8");
    assert.doesNotThrow(() => JSON.parse(raw), `Invalid JSON in ${relJson}`);
  }

  for (const relDoc of DOC_FILES) {
    const content = fs.readFileSync(path.join(REPO_ROOT, relDoc), "utf8");
    const jsonBlockRegex = /```json\r?\n([\s\S]*?)```/g;
    let match;
    while ((match = jsonBlockRegex.exec(content)) !== null) {
      const block = match[1];
      assert.doesNotThrow(
        () => JSON.parse(block),
        `Invalid JSON code block in ${relDoc}:\n${block}`,
      );
    }
  }
});

test("no private machine paths or credentials appear in repository docs, scripts, or configs", () => {
  const dirsToScan = ["README.md", "install.sh", "guides", "config", "scripts", "tests"];
  const forbiddenPatterns = [
    /\/Users\/shovon/i,
    /\/home\/shovon/i,
    /ghp_[A-Za-z0-9]{20,}/,
    /sk-[A-Za-z0-9]{20,}/,
    /AIza[0-9A-Za-z\-_]{20,}/,
  ];

  const walk = (relPath) => {
    const abs = path.join(REPO_ROOT, relPath);
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      for (const entry of fs.readdirSync(abs)) {
        walk(path.join(relPath, entry));
      }
      return;
    }
    const content = fs.readFileSync(abs, "utf8");
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `Forbidden pattern ${pattern} matched in ${relPath}`,
      );
    }
  };

  for (const item of dirsToScan) {
    walk(item);
  }
});

test("documented CLI options exist in install.sh --help and sync-global-skills.mjs --help", () => {
  const installHelp = spawnSync("bash", [path.join(REPO_ROOT, "install.sh"), "--help"], {
    encoding: "utf8",
  });
  assert.equal(installHelp.status, 0);
  for (const flag of [
    "--copy-skills",
    "--link-skills",
    "--sync-mode",
    "--skills-only",
    "--gemini",
    "--claude",
    "--with-zed",
    "--with-launchd",
    "--all",
    "--force",
    "--dry-run",
  ]) {
    assert.ok(installHelp.stdout.includes(flag), `Missing ${flag} in install.sh --help`);
  }

  const syncHelp = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, "config", "gemini", "sync-global-skills.mjs"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(syncHelp.status, 0);
  for (const flag of ["--mode", "--symlink", "--copy", "--dry-run", "--force"]) {
    assert.ok(syncHelp.stdout.includes(flag), `Missing ${flag} in sync-global-skills.mjs --help`);
  }
});
