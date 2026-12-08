#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MANIFEST_FILENAME = ".sync-manifest.json";

function getDefaultPaths(homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir()) {
  const agentsSkillsDir = path.join(homeDir, ".agents", "skills");
  const lockPath = path.join(homeDir, ".agents", ".skill-lock.json");
  const configSkillsDir = path.join(homeDir, ".gemini", "config", "skills");
  const catalogDir = path.join(configSkillsDir, "global-skills-catalog");
  const libraryDir = path.join(catalogDir, "library");
  const manifestPath = path.join(catalogDir, MANIFEST_FILENAME);
  return {
    homeDir,
    agentsSkillsDir,
    lockPath,
    configSkillsDir,
    catalogDir,
    libraryDir,
    manifestPath,
  };
}

function printHelp() {
  console.log(`Usage: node sync-global-skills.mjs [options]

Synchronizes ~/.agents/skills/ into ~/.gemini/config/skills/ with progressive
discovery (direct core skills + global-skills-catalog/library/).

Options:
  --mode <symlink|copy>  Sync strategy (default: preserve existing / symlink)
  --symlink              Alias for --mode symlink
  --copy                 Alias for --mode copy
  --dry-run              Preview planned changes without touching disk
  --force                Replace conflicting unmanaged directories/links
  -h, --help             Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    mode: "",
    dryRun: false,
    force: false,
    help: false,
  };
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a === "--symlink") {
      opts.mode = "symlink";
    } else if (a === "--copy") {
      opts.mode = "copy";
    } else if (a === "--mode" || a.startsWith("--mode=")) {
      const val = a.startsWith("--mode=") ? a.slice("--mode=".length) : args[++i];
      if (val !== "symlink" && val !== "copy") {
        throw new Error(`Invalid --mode '${val || ""}' (expected: symlink | copy)`);
      }
      opts.mode = val;
    } else if (a === "--dry-run") {
      opts.dryRun = true;
    } else if (a === "--force") {
      opts.force = true;
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

function lstatSafe(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function statSafe(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function realpathSafe(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

function isSamePathOrSubpath(candidate, parentDir) {
  const normCand = path.resolve(candidate);
  const normParent = path.resolve(parentDir);
  if (normCand === normParent) return true;
  const prefix = normParent.endsWith(path.sep) ? normParent : `${normParent}${path.sep}`;
  return normCand.startsWith(prefix);
}

function isInsideDir(candidate, parentDir) {
  const realCand = realpathSafe(candidate);
  const realParent = realpathSafe(parentDir);
  if (realCand && realParent) {
    const prefix = realParent.endsWith(path.sep) ? realParent : `${realParent}${path.sep}`;
    if (realCand.startsWith(prefix)) return true;
  }
  const resolvedCand = path.resolve(candidate);
  const resolvedParent = path.resolve(parentDir);
  const prefix = resolvedParent.endsWith(path.sep) ? resolvedParent : `${resolvedParent}${path.sep}`;
  return resolvedCand.startsWith(prefix);
}

function ensureSafeDest(dst, configSkillsDir) {
  const resolvedDst = path.resolve(dst);
  const resolvedConfig = path.resolve(configSkillsDir);
  if (!isSamePathOrSubpath(resolvedDst, resolvedConfig) || resolvedDst === resolvedConfig) {
    throw new Error(`Refusing to write outside ${resolvedConfig}: ${resolvedDst}`);
  }
}

function ensureRealDir(dirPath, dryRun = false) {
  const st = lstatSafe(dirPath);
  if (st && (st.isSymbolicLink() || !st.isDirectory())) {
    if (!dryRun) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  }
  if (!dryRun) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writeFileIfChanged(filePath, content, dryRun = false) {
  try {
    const existing = fs.readFileSync(filePath, "utf8");
    if (existing === content) return false;
  } catch {
    // file does not exist yet
  }
  if (!dryRun) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, filePath);
  }
  return true;
}

function listFilesRelative(dirPath, base = dirPath, acc = []) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    const rel = path.relative(base, full);
    const st = statSafe(full);
    if (!st) continue;
    if (st.isDirectory()) {
      acc.push({ rel, type: "dir", size: 0 });
      listFilesRelative(full, base, acc);
    } else if (st.isFile()) {
      acc.push({ rel, type: "file", size: st.size });
    }
  }
  return acc;
}

function dirsEqual(srcDir, dstDir) {
  const srcReal = realpathSafe(srcDir);
  const dstReal = realpathSafe(dstDir);
  if (!srcReal || !dstReal) return false;
  if (srcReal === dstReal) return true;

  let srcEntries;
  let dstEntries;
  try {
    srcEntries = listFilesRelative(srcReal);
    dstEntries = listFilesRelative(dstReal);
  } catch {
    return false;
  }
  if (srcEntries.length !== dstEntries.length) return false;

  for (let i = 0; i < srcEntries.length; i++) {
    const a = srcEntries[i];
    const b = dstEntries[i];
    if (a.rel !== b.rel || a.type !== b.type || a.size !== b.size) {
      return false;
    }
    if (a.type === "file") {
      const bufA = fs.readFileSync(path.join(srcReal, a.rel));
      const bufB = fs.readFileSync(path.join(dstReal, b.rel));
      if (!bufA.equals(bufB)) return false;
    }
  }
  return true;
}

function copyDirAtomic(srcDir, dstDir, configSkillsDir) {
  ensureSafeDest(dstDir, configSkillsDir);
  const srcReal = realpathSafe(srcDir) || srcDir;
  const parent = path.dirname(dstDir);
  fs.mkdirSync(parent, { recursive: true });
  const stageDir = `${dstDir}.stage.${process.pid}.${Date.now()}`;
  const backupDir = `${dstDir}.bak.${process.pid}.${Date.now()}`;
  let movedOld = false;
  try {
    fs.cpSync(srcReal, stageDir, { recursive: true, dereference: true });
    if (lstatSafe(dstDir)) {
      fs.renameSync(dstDir, backupDir);
      movedOld = true;
    }
    fs.renameSync(stageDir, dstDir);
    if (movedOld) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  } catch (err) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    if (movedOld && !lstatSafe(dstDir) && lstatSafe(backupDir)) {
      try {
        fs.renameSync(backupDir, dstDir);
      } catch {
        // leave backup for recovery
      }
    }
    throw err;
  }
}

function createSymlinkReplacingExisting(srcDir, dstDir, configSkillsDir, isManagedOrIdentical) {
  ensureSafeDest(dstDir, configSkillsDir);
  const linkType = process.platform === "win32" ? "junction" : "dir";
  fs.mkdirSync(path.dirname(dstDir), { recursive: true });

  const existingStat = lstatSafe(dstDir);
  if (!existingStat) {
    fs.symlinkSync(srcDir, dstDir, linkType);
    return "linked";
  }

  if (existingStat.isSymbolicLink()) {
    fs.rmSync(dstDir, { recursive: true, force: true });
    fs.symlinkSync(srcDir, dstDir, linkType);
    return "relinked";
  }

  if (!isManagedOrIdentical) {
    return "skipped-conflict";
  }

  const backupDir = `${dstDir}.bak.${process.pid}.${Date.now()}`;
  fs.renameSync(dstDir, backupDir);
  try {
    fs.symlinkSync(srcDir, dstDir, linkType);
    fs.rmSync(backupDir, { recursive: true, force: true });
    return "linked";
  } catch (err) {
    if (!lstatSafe(dstDir) && lstatSafe(backupDir)) {
      try {
        fs.renameSync(backupDir, dstDir);
      } catch {
        // leave backup
      }
    }
    throw err;
  }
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

function readManifestSafe(manifestPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (parsed && typeof parsed === "object") {
      return {
        version: parsed.version || 1,
        mode: parsed.mode === "copy" || parsed.mode === "symlink" ? parsed.mode : "",
        direct: Array.isArray(parsed.direct) ? parsed.direct : [],
        catalog: Array.isArray(parsed.catalog) ? parsed.catalog : [],
      };
    }
  } catch {
    // no manifest yet
  }
  return { version: 1, mode: "", direct: [], catalog: [] };
}

function isManagedEntry(entryPath, entryName, prevManagedSet, agentsSkillsDir) {
  if (prevManagedSet.has(entryName)) return true;
  const st = lstatSafe(entryPath);
  if (!st || !st.isSymbolicLink()) return false;
  try {
    const rawTarget = fs.readlinkSync(entryPath);
    const resolvedTarget = path.resolve(path.dirname(entryPath), rawTarget);
    if (isInsideDir(resolvedTarget, agentsSkillsDir)) return true;
  } catch {
    return false;
  }
  return false;
}

function detectExistingSymlinkMode(configSkillsDir, libraryDir, agentsSkillsDir) {
  for (const dir of [configSkillsDir, libraryDir]) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (name === "global-skills-catalog" || name.startsWith(".")) continue;
      const full = path.join(dir, name);
      const st = lstatSafe(full);
      if (st?.isSymbolicLink()) {
        try {
          const target = path.resolve(dir, fs.readlinkSync(full));
          if (isInsideDir(target, agentsSkillsDir)) return "symlink";
        } catch {
          // ignore
        }
      }
    }
  }
  return "";
}

export function syncGlobalSkills(options = {}) {
  const paths = getDefaultPaths(options.homeDir);
  const {
    agentsSkillsDir,
    lockPath,
    configSkillsDir,
    catalogDir,
    libraryDir,
    manifestPath,
  } = paths;
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);

  if (!fs.existsSync(agentsSkillsDir)) {
    return {
      skippedAll: true,
      mode: options.mode || "symlink",
      directCount: 0,
      catalogCount: 0,
      linked: 0,
      relinked: 0,
      copied: 0,
      unchanged: 0,
      removed: 0,
      preservedCustom: 0,
      skipped: 0,
      errors: 0,
      warnings: [`No ${agentsSkillsDir} directory found; skipping sync.`],
    };
  }

  let lockSkills = {};
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    lockSkills = lock.skills || {};
  } catch {
    // ignore missing lockfile
  }

  const prevManifest = readManifestSafe(manifestPath);
  const envMode = process.env.AGY_SYNC_MODE;
  let effectiveMode =
    options.mode ||
    (envMode === "symlink" || envMode === "copy" ? envMode : "") ||
    prevManifest.mode ||
    detectExistingSymlinkMode(configSkillsDir, libraryDir, agentsSkillsDir) ||
    "symlink";

  ensureRealDir(configSkillsDir, dryRun);
  ensureRealDir(catalogDir, dryRun);
  ensureRealDir(libraryDir, dryRun);

  const warnings = [];
  let brokenSourceCount = 0;

  const rawEntries = fs
    .readdirSync(agentsSkillsDir)
    .filter((name) => !name.startsWith("."))
    .sort((a, b) => a.localeCompare(b));

  const validSkillNames = [];
  for (const name of rawEntries) {
    if (name === "global-skills-catalog") {
      warnings.push(`Skipping reserved skill name '${name}' in ${agentsSkillsDir}.`);
      continue;
    }
    const entryPath = path.join(agentsSkillsDir, name);
    const lst = lstatSafe(entryPath);
    const st = statSafe(entryPath);
    if (lst?.isSymbolicLink() && !st) {
      warnings.push(`Skipped broken source skill symlink: ${entryPath}`);
      brokenSourceCount += 1;
      continue;
    }
    if (!st || !st.isDirectory()) continue;
    const skillMd = path.join(entryPath, "SKILL.md");
    if (!fs.existsSync(skillMd)) continue;
    validSkillNames.push(name);
  }

  const directSkills = [];
  const catalogSkills = [];
  for (const name of validSkillNames) {
    const srcRepo = lockSkills[name]?.source || "";
    if (srcRepo !== "G1Joshi/Agent-Skills" && directSkills.length < 25) {
      directSkills.push(name);
    } else {
      catalogSkills.push(name);
    }
  }

  const stats = {
    skippedAll: false,
    mode: effectiveMode,
    directCount: directSkills.length,
    catalogCount: catalogSkills.length,
    linked: 0,
    relinked: 0,
    copied: 0,
    unchanged: 0,
    removed: 0,
    preservedCustom: 0,
    skipped: brokenSourceCount,
    errors: 0,
    warnings,
    indexUpdated: false,
    skillMdUpdated: false,
  };

  // 1. Clean stale managed entries (preserving user custom directories)
  const prevManagedDirect = new Set(prevManifest.direct);
  const expectedTopLevel = new Set(["global-skills-catalog", ...directSkills]);
  if (fs.existsSync(configSkillsDir)) {
    for (const existing of fs.readdirSync(configSkillsDir)) {
      if (existing.startsWith(".") || expectedTopLevel.has(existing)) continue;
      const existingPath = path.join(configSkillsDir, existing);
      if (isManagedEntry(existingPath, existing, prevManagedDirect, agentsSkillsDir)) {
        if (!dryRun) {
          ensureSafeDest(existingPath, configSkillsDir);
          fs.rmSync(existingPath, { recursive: true, force: true });
        }
        stats.removed += 1;
      } else {
        stats.preservedCustom += 1;
      }
    }
  }

  const prevManagedCatalog = new Set(prevManifest.catalog);
  const expectedLib = new Set(catalogSkills);
  if (fs.existsSync(libraryDir)) {
    for (const existing of fs.readdirSync(libraryDir)) {
      if (existing.startsWith(".") || expectedLib.has(existing)) continue;
      const existingPath = path.join(libraryDir, existing);
      if (isManagedEntry(existingPath, existing, prevManagedCatalog, agentsSkillsDir)) {
        if (!dryRun) {
          ensureSafeDest(existingPath, configSkillsDir);
          fs.rmSync(existingPath, { recursive: true, force: true });
        }
        stats.removed += 1;
      } else {
        stats.preservedCustom += 1;
      }
    }
  }

  // 2. Sync a single skill entry
  const syncEntry = (name, dstDir, prevManagedSet) => {
    const srcDir = path.join(agentsSkillsDir, name);
    const srcReal = realpathSafe(srcDir);
    if (!srcReal) {
      stats.errors += 1;
      warnings.push(`Cannot resolve source skill directory: ${srcDir}`);
      return false;
    }

    const dstLstat = lstatSafe(dstDir);
    const dstReal = realpathSafe(dstDir);

    if (effectiveMode === "symlink") {
      if (dstLstat?.isSymbolicLink()) {
        let rawLink = "";
        try {
          rawLink = fs.readlinkSync(dstDir);
        } catch {
          rawLink = "";
        }
        const resolvedRaw = path.resolve(path.dirname(dstDir), rawLink);
        const matchesCanonical = dstReal === srcReal && resolvedRaw === path.resolve(srcDir);
        if (matchesCanonical) {
          stats.unchanged += 1;
          return true;
        }
        // Broken or pointing to a different target
        const managed =
          force ||
          !dstReal ||
          prevManagedSet.has(name) ||
          isInsideDir(resolvedRaw, agentsSkillsDir);
        if (!managed) {
          stats.skipped += 1;
          warnings.push(`Preserved unmanaged symlink ${dstDir} -> ${rawLink} (use --force to replace).`);
          return true;
        }
        if (dryRun) {
          stats.relinked += 1;
          return true;
        }
        try {
          createSymlinkReplacingExisting(srcDir, dstDir, configSkillsDir, true);
          stats.relinked += 1;
          return true;
        } catch (err) {
          if (err?.code === "EPERM" || err?.code === "ENOTSUP" || err?.code === "EXDEV") {
            effectiveMode = "copy";
            stats.mode = "copy";
            warnings.push(`Symlinks unsupported (${err.code}); falling back to copy mode.`);
          } else {
            stats.errors += 1;
            warnings.push(`Failed to relink ${dstDir}: ${err.message}`);
            return false;
          }
        }
      } else if (dstLstat) {
        // Real directory or file at dstDir
        const isManagedOrSame =
          force ||
          prevManagedSet.has(name) ||
          (dstLstat.isDirectory() && dirsEqual(srcReal, dstDir));
        if (!isManagedOrSame) {
          stats.skipped += 1;
          warnings.push(
            `Skipped conflicting custom directory ${dstDir} (not in sync manifest and differs from ${srcDir}; use --force to replace).`,
          );
          return true;
        }
        if (dryRun) {
          stats.linked += 1;
          return true;
        }
        try {
          const res = createSymlinkReplacingExisting(srcDir, dstDir, configSkillsDir, true);
          if (res === "linked") stats.linked += 1;
          else if (res === "relinked") stats.relinked += 1;
          else stats.skipped += 1;
          return true;
        } catch (err) {
          if (err?.code === "EPERM" || err?.code === "ENOTSUP" || err?.code === "EXDEV") {
            effectiveMode = "copy";
            stats.mode = "copy";
            warnings.push(`Symlinks unsupported (${err.code}); falling back to copy mode.`);
          } else {
            stats.errors += 1;
            warnings.push(`Failed to link ${dstDir}: ${err.message}`);
            return false;
          }
        }
      } else {
        // Absent
        if (dryRun) {
          stats.linked += 1;
          return true;
        }
        try {
          createSymlinkReplacingExisting(srcDir, dstDir, configSkillsDir, true);
          stats.linked += 1;
          return true;
        } catch (err) {
          if (err?.code === "EPERM" || err?.code === "ENOTSUP" || err?.code === "EXDEV") {
            effectiveMode = "copy";
            stats.mode = "copy";
            warnings.push(`Symlinks unsupported (${err.code}); falling back to copy mode.`);
          } else {
            stats.errors += 1;
            warnings.push(`Failed to link ${dstDir}: ${err.message}`);
            return false;
          }
        }
      }
    }

    // Copy mode (or fallback)
    if (dstLstat?.isSymbolicLink()) {
      const rawLink = fs.readlinkSync(dstDir);
      const resolvedRaw = path.resolve(path.dirname(dstDir), rawLink);
      const managed =
        force ||
        prevManagedSet.has(name) ||
        isInsideDir(resolvedRaw, agentsSkillsDir);
      if (!managed) {
        stats.skipped += 1;
        warnings.push(`Preserved unmanaged symlink ${dstDir} (use --force to replace).`);
        return true;
      }
      if (!dryRun) {
        fs.rmSync(dstDir, { recursive: true, force: true });
        copyDirAtomic(srcReal, dstDir, configSkillsDir);
      }
      stats.copied += 1;
      return true;
    }

    if (dstLstat?.isDirectory()) {
      if (dirsEqual(srcReal, dstDir)) {
        stats.unchanged += 1;
        return true;
      }
      const isManaged = force || prevManagedSet.has(name);
      if (!isManaged && prevManifest.direct.length === 0 && prevManifest.catalog.length === 0) {
        // First migration from legacy sync-global-skills.mjs without manifest:
        // update only if SKILL.md exists (standard skill dir)
        if (!fs.existsSync(path.join(dstDir, "SKILL.md"))) {
          stats.skipped += 1;
          warnings.push(`Skipped non-skill directory ${dstDir} (use --force to replace).`);
          return true;
        }
      } else if (!isManaged) {
        stats.skipped += 1;
        warnings.push(`Skipped conflicting custom directory ${dstDir} (use --force to replace).`);
        return true;
      }
      if (!dryRun) {
        copyDirAtomic(srcReal, dstDir, configSkillsDir);
      }
      stats.copied += 1;
      return true;
    }

    if (dstLstat) {
      if (!force) {
        stats.skipped += 1;
        warnings.push(`Skipped non-directory entry ${dstDir} (use --force to replace).`);
        return true;
      }
    }

    if (!dryRun) {
      copyDirAtomic(srcReal, dstDir, configSkillsDir);
    }
    stats.copied += 1;
    return true;
  };

  for (const name of directSkills) {
    syncEntry(name, path.join(configSkillsDir, name), prevManagedDirect);
  }

  const indexLines = [
    "# Global Skills Catalog Index",
    "",
    `Total catalog skills: ${catalogSkills.length} (plus ${directSkills.length} directly loaded skills).`,
    `Read any skill via \`view_file\` at \`${libraryDir}/<name>/SKILL.md\`.`,
    "",
  ];

  for (const name of catalogSkills) {
    const srcDir = path.join(agentsSkillsDir, name);
    const dstDir = path.join(libraryDir, name);
    syncEntry(name, dstDir, prevManagedCatalog);
    const skillMdForMeta = fs.existsSync(path.join(dstDir, "SKILL.md"))
      ? path.join(dstDir, "SKILL.md")
      : path.join(srcDir, "SKILL.md");
    const desc = parseSkillMeta(skillMdForMeta);
    indexLines.push(`- **${name}**: ${desc}`);
  }

  stats.indexUpdated = writeFileIfChanged(
    path.join(catalogDir, "index.md"),
    indexLines.join("\n") + "\n",
    dryRun,
  );

  const skillMdContent = `---
name: global-skills-catalog
description: Universal catalog of ${catalogSkills.length}+ specialized technology, framework, database, cloud, DevOps, security, testing, and AI/ML skills installed globally on this machine. Use whenever a task involves any specific stack, tool, library, or domain not already covered by directly loaded skills.
---

# Global Skills Catalog

This machine has ${catalogSkills.length} specialized skills synced globally inside this skill's \`library/\` directory (alongside ${directSkills.length} always-loaded core skills in \`~/.gemini/config/skills/\`).

## How to Use

1. Check \`${catalogDir}/index.md\` (via \`view_file\` or \`batch_search\`) to find the skill(s) matching the task's tech stack (e.g., \`react\`, \`nextjs\`, \`postgresql\`, \`docker\`, \`rust\`, \`python\`, \`prisma\`, \`playwright\`, etc.).
2. Read \`${libraryDir}/<skill-name>/SKILL.md\` using \`view_file\` BEFORE implementing or advising on that technology.
3. Apply the skill's patterns, best practices, and checklists to the task.
`;

  stats.skillMdUpdated = writeFileIfChanged(
    path.join(catalogDir, "SKILL.md"),
    skillMdContent,
    dryRun,
  );

  const nextManifest = {
    version: 1,
    mode: effectiveMode,
    direct: directSkills,
    catalog: catalogSkills,
  };
  writeFileIfChanged(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, dryRun);

  return stats;
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectRun()) {
  try {
    const opts = parseArgs(process.argv);
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    const res = syncGlobalSkills(opts);
    for (const w of res.warnings) {
      console.warn(`Warning: ${w}`);
    }
    if (res.skippedAll) {
      process.exit(0);
    }
    const prefix = opts.dryRun ? "[dry-run] " : "";
    console.log(
      `${prefix}Synced ${res.directCount} direct skills + ${res.catalogCount} catalog skills (mode: ${res.mode}).`,
    );
    console.log(
      `  linked=${res.linked}, relinked=${res.relinked}, copied=${res.copied}, unchanged=${res.unchanged}, removed=${res.removed}, preserved_custom=${res.preservedCustom}, skipped=${res.skipped}, errors=${res.errors}`,
    );
    if (res.errors > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
