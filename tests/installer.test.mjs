import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { mergeZedSettings, parseJsonc } from "../scripts/merge-zed-settings.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "skillissue-inst-test-"));
}

function runInstaller(args, homeDir, cwd = REPO_ROOT) {
  return spawnSync("bash", [path.join(cwd, "install.sh"), ...args], {
    cwd,
    env: {
      ...process.env,
      HOME: homeDir,
    },
    encoding: "utf8",
    timeout: 60_000,
  });
}

test("install.sh copy mode installs skills, plugin, routing rule, and syncs catalog in fresh HOME", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const res = runInstaller(["--copy-skills"], home);
  assert.equal(res.status, 0, `install.sh failed:\n${res.stderr}\n${res.stdout}`);

  const agentsSkills = path.join(home, ".agents", "skills");
  assert.ok(fs.existsSync(path.join(agentsSkills, "frontend-design", "SKILL.md")));
  assert.equal(fs.lstatSync(path.join(agentsSkills, "frontend-design")).isSymbolicLink(), false);
  assert.ok(fs.existsSync(path.join(home, ".agents", ".skill-lock.json")));

  // Routing rule installed
  const routingRule = path.join(home, ".gemini", "config", "rules", "agy-fast-routing.md");
  assert.ok(fs.existsSync(routingRule));
  assert.match(fs.readFileSync(routingRule, "utf8"), /agy-fast/);

  // Catalog synced via symlinks by default
  const geminiDirect = path.join(home, ".gemini", "config", "skills", "frontend-design");
  assert.ok(fs.lstatSync(geminiDirect).isSymbolicLink());
  assert.ok(
    fs.existsSync(path.join(home, ".gemini", "config", "skills", "global-skills-catalog", "index.md")),
  );
});

test("install.sh --link-skills creates symlinks, is idempotent, and repairs broken links", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  // Pre-seed custom skill, custom symlink, and broken symlink
  const agentsSkills = path.join(home, ".agents", "skills");
  fs.mkdirSync(path.join(agentsSkills, "my-custom-skill"), { recursive: true });
  fs.writeFileSync(path.join(agentsSkills, "my-custom-skill", "SKILL.md"), "# custom\n");

  const customTarget = path.join(home, "custom-external-skill");
  fs.mkdirSync(customTarget, { recursive: true });
  fs.writeFileSync(path.join(customTarget, "SKILL.md"), "# ext\n");
  fs.symlinkSync(customTarget, path.join(agentsSkills, "my-custom-link"));

  // Broken symlink for a known skill name
  fs.symlinkSync("/nonexistent/old/repo/skills/react", path.join(agentsSkills, "react"));

  const first = runInstaller(["--link-skills"], home);
  assert.equal(first.status, 0, first.stderr);

  const reactLink = path.join(agentsSkills, "react");
  assert.ok(fs.lstatSync(reactLink).isSymbolicLink());
  assert.equal(
    fs.realpathSync(reactLink),
    fs.realpathSync(path.join(REPO_ROOT, "skills", "react")),
  );

  // Custom skill and unrelated symlink untouched
  assert.ok(fs.existsSync(path.join(agentsSkills, "my-custom-skill", "SKILL.md")));
  assert.equal(fs.readlinkSync(path.join(agentsSkills, "my-custom-link")), customTarget);

  // Repeat run is idempotent and reports unchanged
  const second = runInstaller(["--link-skills"], home);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /updated\/linked=0, unchanged=356, skipped=0/);
});

test("install.sh preserves local plugin rules, updater config, skill-lock, and newer installed plugin", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  // First install
  const res1 = runInstaller([], home);
  assert.equal(res1.status, 0, res1.stderr);

  // Customize local rules, routing rule, cache config, and skill-lock
  const localRule = path.join(home, ".gemini", "config", "plugins", "agy-fast", "rules", "AGENTS.local.md");
  const extraLocalRule = path.join(home, ".gemini", "config", "plugins", "agy-fast", "rules", "team.local.md");
  fs.writeFileSync(localRule, "---\ntrigger: always_on\n---\n# Custom Local Rule\n");
  fs.writeFileSync(extraLocalRule, "# Team rule\n");

  const globalRouting = path.join(home, ".gemini", "config", "rules", "agy-fast-routing.md");
  fs.writeFileSync(globalRouting, "# Custom Routing Override\n");

  const cacheCfg = path.join(home, ".gemini", "cache", "agy-fast", "config.json");
  fs.writeFileSync(cacheCfg, '{"autoUpdate":"off","checkIntervalHours":48}\n');

  const lockFile = path.join(home, ".agents", ".skill-lock.json");
  fs.writeFileSync(lockFile, '{"version":3,"skills":{"custom-keep":{"source":"local"}}}\n');

  // Re-run install.sh
  const res2 = runInstaller([], home);
  assert.equal(res2.status, 0, res2.stderr);

  assert.match(fs.readFileSync(localRule, "utf8"), /Custom Local Rule/);
  assert.equal(fs.readFileSync(extraLocalRule, "utf8"), "# Team rule\n");
  assert.equal(fs.readFileSync(globalRouting, "utf8"), "# Custom Routing Override\n");
  assert.match(fs.readFileSync(cacheCfg, "utf8"), /"autoUpdate":"off"/);
  assert.match(fs.readFileSync(lockFile, "utf8"), /custom-keep/);

  // Simulate newer plugin installed via npx (e.g. 9.9.9)
  const pluginJsonPath = path.join(home, ".gemini", "config", "plugins", "agy-fast", "plugin.json");
  const pj = JSON.parse(fs.readFileSync(pluginJsonPath, "utf8"));
  pj.version = "9.9.9";
  fs.writeFileSync(pluginJsonPath, JSON.stringify(pj, null, 2));

  const res3 = runInstaller([], home);
  assert.equal(res3.status, 0, res3.stderr);
  assert.match(res3.stdout, /Preserved newer installed agy-fast v9\.9\.9/);
  assert.equal(JSON.parse(fs.readFileSync(pluginJsonPath, "utf8")).version, "9.9.9");
});

test("install.sh --link-agents links canonical skills into detected agent dirs and preserves custom entries", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  // Pretend Cursor and Claude Code are installed; leave OpenCode absent.
  const cursorSkills = path.join(home, ".cursor", "skills");
  fs.mkdirSync(cursorSkills, { recursive: true });
  fs.writeFileSync(path.join(cursorSkills, "my-own-skill"), "custom file, must survive\n");
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });

  const res = runInstaller(["--skills-only", "--link-skills", "--link-agents"], home);
  assert.equal(res.status, 0, `install.sh failed:\n${res.stderr}\n${res.stdout}`);

  const agentsSkills = path.join(home, ".agents", "skills");
  const linkedReact = path.join(cursorSkills, "react");
  assert.ok(fs.lstatSync(linkedReact).isSymbolicLink());
  assert.equal(fs.readlinkSync(linkedReact), path.join(agentsSkills, "react"));

  const entries = fs.readdirSync(cursorSkills);
  assert.equal(entries.filter((n) => n !== "my-own-skill").length, 356);
  assert.equal(fs.readFileSync(path.join(cursorSkills, "my-own-skill"), "utf8"), "custom file, must survive\n");

  // Claude Code was detected too and got the full set; OpenCode was not created.
  assert.ok(fs.lstatSync(path.join(home, ".claude", "skills", "react")).isSymbolicLink());
  assert.equal(fs.existsSync(path.join(home, ".config", "opencode")), false);

  // Linked target dirs are recorded so the updater can refresh them later.
  const recorded = fs.readFileSync(path.join(home, ".agents", ".skillissue-agents"), "utf8");
  assert.match(recorded, /\.cursor\/skills/);
  assert.match(recorded, /\.claude\/skills/);

  // Re-run is idempotent: no duplicates, no errors.
  const res2 = runInstaller(["--skills-only", "--link-skills", "--link-agents"], home);
  assert.equal(res2.status, 0, res2.stderr);
  assert.equal(fs.readdirSync(cursorSkills).filter((n) => n !== "my-own-skill").length, 356);
});

test("install.sh --with-zed merges safely without clobbering existing Zed settings (JSONC supported)", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const zedDir = path.join(home, ".config", "zed");
  fs.mkdirSync(zedDir, { recursive: true });
  const zedSettingsPath = path.join(zedDir, "settings.json");

  const existingZed = `{
    // User's personal Zed configuration
    "theme": "Gruvbox Dark",
    "buffer_font_size": 17,
    "agent": {
      "default_model": {
        "provider": "anthropic",
        "model": "claude-sonnet-4"
      },
      "tool_permissions": {
        "default": "confirm"
      }
    },
    "context_servers": {
      "postgres": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-postgres"],
      }
    },
    "agent_servers": {
      "custom-agent": {
        "type": "custom",
        "command": "my-agent",
      },
    },
  }\n`;
  fs.writeFileSync(zedSettingsPath, existingZed, "utf8");

  const res = runInstaller(["--skills-only", "--with-zed"], home);
  assert.equal(res.status, 0, res.stderr);

  const merged = JSON.parse(fs.readFileSync(zedSettingsPath, "utf8"));
  assert.equal(merged.theme, "Gruvbox Dark");
  assert.equal(merged.buffer_font_size, 17);
  assert.equal(merged.agent.default_model.model, "claude-sonnet-4");
  assert.equal(merged.agent.tool_permissions.default, "confirm");
  assert.deepEqual(merged.context_servers.postgres, {
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-postgres"],
  });
  assert.deepEqual(merged.agent_servers["custom-agent"], {
    type: "custom",
    command: "my-agent",
  });
  assert.deepEqual(merged.context_servers["agy-fast"], {
    command: "node",
    args: [path.join(home, ".gemini", "config", "plugins", "agy-fast", "dist", "mcp-server.mjs")],
    timeout: 120,
  });
  assert.deepEqual(merged.agent_servers["antigravity-acp"], { type: "registry" });

  // Backup file must exist
  const backups = fs.readdirSync(zedDir).filter((f) => f.startsWith("settings.json.bak."));
  assert.equal(backups.length, 1);

  // Repeat merge should be a no-op (no extra backup)
  const second = mergeZedSettings({
    targetPath: zedSettingsPath,
    templatePath: path.join(REPO_ROOT, "config", "zed", "settings.json"),
    homeDir: home,
  });
  assert.equal(second.status, "unchanged");
  assert.equal(second.changed, false);
});

test("parseJsonc handles comments and trailing commas without altering strings", () => {
  const parsed = parseJsonc(`{
    // comment with "quotes"
    "url": "https://example.com//keep-me/*also*/", /* block */
    "arr": [1, 2,],
  }`);
  assert.deepEqual(parsed, {
    url: "https://example.com//keep-me/*also*/",
    arr: [1, 2],
  });
});

test("install.sh rolls back partial changes if symlink/copy fails mid-run", (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "skillissue-rollback-test-"));
  const home = makeTempHome();
  t.after(() => {
    // Restore permissions before cleanup
    const ro = path.join(home, ".agents", "skills", "beta");
    try {
      fs.chmodSync(ro, 0o755);
    } catch {
      // ignore
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  // Build minimal repo clone with 2 skills (alpha, beta) and a bad skill link failure on beta
  fs.mkdirSync(path.join(tmpRoot, "skills", "alpha"), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, "skills", "beta"), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, "config", "agents"), { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, "skills", "alpha", "SKILL.md"), "# alpha\n");
  fs.writeFileSync(path.join(tmpRoot, "skills", "beta", "SKILL.md"), "# beta\n");
  fs.writeFileSync(path.join(tmpRoot, "config", "agents", ".skill-lock.json"), '{"version":3,"skills":{"alpha":{},"beta":{}}}\n');
  fs.copyFileSync(path.join(REPO_ROOT, "install.sh"), path.join(tmpRoot, "install.sh"));

  // Pre-create beta as an unwritable directory containing a file so mv/backup or symlink fails
  // Wait: on macOS, if ~/.agents/skills/beta is inside writable ~/.agents/skills, mv succeeds!
  // Instead, make ~/.agents/skills/beta/.. ? No, make a file at ~/.agents/skills/beta AND make beta inside a read-only subdir?
  // Even simpler: pre-seed alpha with a pre-existing directory, and make beta source unreadable or simulate failure by making ~/.agents/skills/beta a directory and pre-creating a read-only immutable? No, chmod 0555 on ~/.agents/skills after creating alpha won't work before alpha.
  // Make skills/beta/secret unreadable (chmod 0000) in copy mode so cp -R fails!
  fs.writeFileSync(path.join(tmpRoot, "skills", "beta", "unreadable.txt"), "secret\n");
  fs.chmodSync(path.join(tmpRoot, "skills", "beta", "unreadable.txt"), 0o000);

  // Pre-seed alpha in home so we verify original alpha is restored on rollback
  const targetAlpha = path.join(home, ".agents", "skills", "alpha");
  fs.mkdirSync(targetAlpha, { recursive: true });
  fs.writeFileSync(path.join(targetAlpha, "SKILL.md"), "# original-alpha\n");
  fs.writeFileSync(path.join(home, ".agents", ".skill-lock.json"), '{"version":3,"skills":{"alpha":{},"beta":{}}}\n');

  const res = runInstaller(["--skills-only", "--copy-skills"], home, tmpRoot);
  // Restore perms for cleanup
  fs.chmodSync(path.join(tmpRoot, "skills", "beta", "unreadable.txt"), 0o644);

  if (process.getuid && process.getuid() !== 0) {
    assert.notEqual(res.status, 0, "Expected install.sh to fail on unreadable source file");
    assert.match(res.stderr, /rolling back/i);
    assert.equal(fs.readFileSync(path.join(targetAlpha, "SKILL.md"), "utf8"), "# original-alpha\n");
    assert.equal(fs.existsSync(path.join(home, ".agents", "skills", "beta")), false);
  }
});

test("install.sh --dry-run leaves HOME completely untouched", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const res = runInstaller(["--dry-run", "--link-skills", "--with-zed"], home);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(fs.readdirSync(home), []);
});
