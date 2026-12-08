import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { syncGlobalSkills } from "../config/gemini/sync-global-skills.mjs";

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "skillissue-sync-test-"));
}

function writeSkill(baseDir, name, desc) {
  const dir = path.join(baseDir, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${desc}\n---\n\n# ${name}\n`,
    "utf8",
  );
  return dir;
}

test("syncGlobalSkills preserves symlinks, handles symlinked source skills, and is idempotent", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const repoSkills = path.join(home, "repo-skills");
  const agentsSkills = path.join(home, ".agents", "skills");
  fs.mkdirSync(repoSkills, { recursive: true });
  fs.mkdirSync(agentsSkills, { recursive: true });

  // Mix of real dir and symlinked source skills (like --link-skills produces!)
  const coreReal = writeSkill(repoSkills, "frontend-design", "Frontend design skill");
  fs.symlinkSync(coreReal, path.join(agentsSkills, "frontend-design"));

  const libReal = writeSkill(repoSkills, "postgresql", "Postgres skill");
  fs.symlinkSync(libReal, path.join(agentsSkills, "postgresql"));

  writeSkill(agentsSkills, "docker", "Docker skill");

  fs.writeFileSync(
    path.join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      version: 3,
      skills: {
        "frontend-design": { source: "anthropics/skills" },
        postgresql: { source: "G1Joshi/Agent-Skills" },
        docker: { source: "G1Joshi/Agent-Skills" },
      },
    }),
  );

  const res1 = syncGlobalSkills({ homeDir: home, mode: "symlink" });
  assert.equal(res1.errors, 0);
  assert.equal(res1.directCount, 1);
  assert.equal(res1.catalogCount, 2);
  assert.equal(res1.linked, 3);

  const geminiSkills = path.join(home, ".gemini", "config", "skills");
  const directDst = path.join(geminiSkills, "frontend-design");
  const libDst = path.join(geminiSkills, "global-skills-catalog", "library", "postgresql");

  assert.ok(fs.lstatSync(directDst).isSymbolicLink());
  assert.ok(fs.lstatSync(libDst).isSymbolicLink());
  assert.equal(fs.realpathSync(directDst), fs.realpathSync(coreReal));
  assert.equal(fs.realpathSync(libDst), fs.realpathSync(libReal));

  // Verify index.md and SKILL.md counts
  const indexMd = fs.readFileSync(
    path.join(geminiSkills, "global-skills-catalog", "index.md"),
    "utf8",
  );
  assert.match(indexMd, /Total catalog skills: 2 \(plus 1 directly loaded skills\)\./);
  assert.match(indexMd, /- \*\*postgresql\*\*: Postgres skill/);
  assert.match(indexMd, /- \*\*docker\*\*: Docker skill/);

  // Second run must be completely idempotent (unchanged=3, indexUpdated=false)
  const res2 = syncGlobalSkills({ homeDir: home });
  assert.equal(res2.mode, "symlink");
  assert.equal(res2.unchanged, 3);
  assert.equal(res2.linked, 0);
  assert.equal(res2.copied, 0);
  assert.equal(res2.indexUpdated, false);
  assert.equal(res2.skillMdUpdated, false);
  assert.ok(fs.lstatSync(directDst).isSymbolicLink());
  assert.ok(fs.lstatSync(libDst).isSymbolicLink());
});

test("syncGlobalSkills preserves unmanaged user skills, removes stale managed entries, and repairs broken links", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const agentsSkills = path.join(home, ".agents", "skills");
  writeSkill(agentsSkills, "core-one", "Core one");
  writeSkill(agentsSkills, "temp-lib", "Temporary library skill");
  fs.writeFileSync(
    path.join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      version: 3,
      skills: {
        "core-one": { source: "anthropics/skills" },
        "temp-lib": { source: "G1Joshi/Agent-Skills" },
      },
    }),
  );

  // User-created custom skill directly in ~/.gemini/config/skills/ and library/
  const geminiSkills = path.join(home, ".gemini", "config", "skills");
  writeSkill(geminiSkills, "user-custom-skill", "Should never be deleted");
  writeSkill(path.join(geminiSkills, "global-skills-catalog", "library"), "user-lib-skill", "Keep me");

  // Also a broken source symlink in ~/.agents/skills/
  fs.symlinkSync("/missing/path/broken-skill", path.join(agentsSkills, "broken-skill"));

  const res1 = syncGlobalSkills({ homeDir: home, mode: "symlink" });
  assert.equal(res1.errors, 0);
  assert.equal(res1.skipped, 1); // broken source symlink
  assert.ok(res1.warnings.some((w) => w.includes("broken-skill")));

  // Break managed symlink manually and remove temp-lib from ~/.agents/skills
  const coreLink = path.join(geminiSkills, "core-one");
  fs.rmSync(coreLink);
  fs.symlinkSync("/wrong/target/core-one", coreLink);
  fs.rmSync(path.join(agentsSkills, "temp-lib"), { recursive: true, force: true });

  const res2 = syncGlobalSkills({ homeDir: home });
  assert.equal(res2.relinked, 1);
  assert.equal(res2.removed, 1);
  assert.equal(
    fs.realpathSync(coreLink),
    fs.realpathSync(path.join(agentsSkills, "core-one")),
  );
  assert.equal(
    fs.existsSync(path.join(geminiSkills, "global-skills-catalog", "library", "temp-lib")),
    false,
  );
  // Custom user skills untouched
  assert.ok(fs.existsSync(path.join(geminiSkills, "user-custom-skill", "SKILL.md")));
  assert.ok(
    fs.existsSync(
      path.join(geminiSkills, "global-skills-catalog", "library", "user-lib-skill", "SKILL.md"),
    ),
  );
});

test("syncGlobalSkills copy mode skips unchanged directories and updates changed ones", (t) => {
  const home = makeTempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const agentsSkills = path.join(home, ".agents", "skills");
  writeSkill(agentsSkills, "core-copy", "Initial desc");
  fs.writeFileSync(
    path.join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({ version: 3, skills: { "core-copy": { source: "anthropics/skills" } } }),
  );

  const res1 = syncGlobalSkills({ homeDir: home, mode: "copy" });
  assert.equal(res1.copied, 1);
  assert.equal(fs.lstatSync(path.join(home, ".gemini", "config", "skills", "core-copy")).isSymbolicLink(), false);

  const res2 = syncGlobalSkills({ homeDir: home });
  assert.equal(res2.mode, "copy");
  assert.equal(res2.unchanged, 1);
  assert.equal(res2.copied, 0);

  // Update source skill
  writeSkill(agentsSkills, "core-copy", "Updated desc");
  const res3 = syncGlobalSkills({ homeDir: home });
  assert.equal(res3.copied, 1);
});
