#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function printHelp() {
  console.log(`Usage: node scripts/merge-zed-settings.mjs [options]

Safely merges SkillIssue's agy-fast MCP server and Antigravity ACP agent server
into Zed's settings.json without overwriting existing themes, fonts, models,
permissions, or other context/agent servers.

Options:
  --target <path>     Target Zed settings.json (default: ~/.config/zed/settings.json)
  --template <path>   Base template for fresh installs (default: config/zed/settings.json)
  --force             Update existing context_servers.agy-fast entry if present
  --dry-run           Show planned changes without modifying files
  -h, --help          Show this help message
`);
}

function parseArgs(argv) {
  const home = getHomeDir();
  const opts = {
    target: path.join(home, ".config", "zed", "settings.json"),
    template: path.join(REPO_ROOT, "config", "zed", "settings.json"),
    force: false,
    dryRun: false,
    help: false,
  };
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--target") {
      const next = args[++i];
      if (!next) throw new Error("Missing path after --target");
      opts.target = path.resolve(next);
    } else if (arg === "--template") {
      const next = args[++i];
      if (!next) throw new Error("Missing path after --template");
      opts.template = path.resolve(next);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

/**
 * Strip JSONC line/block comments and trailing commas while preserving strings.
 */
export function parseJsonc(raw) {
  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < raw.length && raw[i] !== "\n" && raw[i] !== "\r") {
        i += 1;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) {
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  // Remove trailing commas before } or ] outside strings
  let cleaned = "";
  inString = false;
  escaped = false;
  for (let j = 0; j < out.length; j++) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) {
        k += 1;
      }
      if (out[k] === "}" || out[k] === "]") {
        continue;
      }
    }
    cleaned += ch;
  }

  const trimmed = cleaned.trim();
  if (!trimmed) return {};
  return JSON.parse(trimmed);
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function expandHomeInTemplate(obj, homeDir) {
  const clone = structuredClone(obj);
  if (process.platform === "darwin") {
    // macOS keeps SF Mono private; .AppleSystemUIFontMonospaced resolves cleanly
    // to native SF Mono without triggering font-not-found warnings in Zed.
    if (clone.buffer_font_family === "SF Mono") {
      clone.buffer_font_family = ".AppleSystemUIFontMonospaced";
    }
    if (clone.agent_buffer_font_family === "SF Mono") {
      clone.agent_buffer_font_family = ".AppleSystemUIFontMonospaced";
    }
    if (isPlainObject(clone.terminal) && clone.terminal.font_family === "SF Mono") {
      clone.terminal.font_family = ".AppleSystemUIFontMonospaced";
    }
  }
  if (isPlainObject(clone.context_servers) && isPlainObject(clone.context_servers["agy-fast"])) {
    const srv = clone.context_servers["agy-fast"];
    if (Array.isArray(srv.args)) {
      srv.args = srv.args.map((a) =>
        typeof a === "string" && a.startsWith("~/")
          ? path.join(homeDir, a.slice(2))
          : a,
      );
    }
  }
  return clone;
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, filePath);
}

export function mergeZedSettings({ targetPath, templatePath, homeDir = getHomeDir(), force = false, dryRun = false }) {
  const mcpServerPath = path.join(
    homeDir,
    ".gemini",
    "config",
    "plugins",
    "agy-fast",
    "dist",
    "mcp-server.mjs",
  );
  const desiredContextServer = {
    command: "node",
    args: [mcpServerPath],
    timeout: 120,
  };
  const desiredAgentServer = {
    type: "registry",
  };

  if (!fs.existsSync(targetPath)) {
    const rawTpl = fs.readFileSync(templatePath, "utf8");
    const tplObj = expandHomeInTemplate(JSON.parse(rawTpl), homeDir);
    if (!dryRun) {
      writeAtomic(targetPath, `${JSON.stringify(tplObj, null, 2)}\n`);
    }
    return {
      status: "created",
      changed: true,
      backupPath: null,
      added: ["full-template", "context_servers.agy-fast", "agent_servers.antigravity-acp"],
    };
  }

  const rawExisting = fs.readFileSync(targetPath, "utf8");
  let existing;
  try {
    existing = parseJsonc(rawExisting);
  } catch (err) {
    throw new Error(
      `Cannot safely parse existing ${targetPath} (${err instanceof Error ? err.message : String(err)}). Leaving your Zed settings untouched; merge config/zed/context-servers-snippet.json manually.`,
    );
  }

  if (!isPlainObject(existing)) {
    throw new Error(
      `Expected a JSON object in ${targetPath}. Leaving your Zed settings untouched.`,
    );
  }

  if (existing.context_servers !== undefined && !isPlainObject(existing.context_servers)) {
    throw new Error(`Existing 'context_servers' in ${targetPath} is not an object; refusing to overwrite.`);
  }
  if (existing.agent_servers !== undefined && !isPlainObject(existing.agent_servers)) {
    throw new Error(`Existing 'agent_servers' in ${targetPath} is not an object; refusing to overwrite.`);
  }

  const merged = structuredClone(existing);
  const added = [];
  const updated = [];

  if (!merged.context_servers) {
    merged.context_servers = {};
  }
  if (!Object.prototype.hasOwnProperty.call(merged.context_servers, "agy-fast")) {
    merged.context_servers["agy-fast"] = desiredContextServer;
    added.push("context_servers.agy-fast");
  } else if (force) {
    const prev = JSON.stringify(merged.context_servers["agy-fast"]);
    const next = JSON.stringify(desiredContextServer);
    if (prev !== next) {
      merged.context_servers["agy-fast"] = desiredContextServer;
      updated.push("context_servers.agy-fast");
    }
  }

  if (!merged.agent_servers) {
    merged.agent_servers = {};
  }
  if (!Object.prototype.hasOwnProperty.call(merged.agent_servers, "antigravity-acp")) {
    merged.agent_servers["antigravity-acp"] = desiredAgentServer;
    added.push("agent_servers.antigravity-acp");
  }

  if (added.length === 0 && updated.length === 0) {
    return {
      status: "unchanged",
      changed: false,
      backupPath: null,
      added: [],
      updated: [],
    };
  }

  let backupPath = null;
  if (!dryRun) {
    backupPath = `${targetPath}.bak.${Math.floor(Date.now() / 1000)}`;
    if (fs.existsSync(backupPath)) {
      backupPath = `${targetPath}.bak.${Date.now()}`;
    }
    fs.copyFileSync(targetPath, backupPath);
    writeAtomic(targetPath, `${JSON.stringify(merged, null, 2)}\n`);
  }

  return {
    status: "merged",
    changed: true,
    backupPath,
    added,
    updated,
  };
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
    const res = mergeZedSettings({
      targetPath: opts.target,
      templatePath: opts.template,
      force: opts.force,
      dryRun: opts.dryRun,
    });
    if (res.status === "created") {
      console.log(`${opts.dryRun ? "[dry-run] Would create" : "Created"} ${opts.target} from template.`);
    } else if (res.status === "unchanged") {
      console.log(`Zed settings already configured (context_servers.agy-fast & agent_servers.antigravity-acp present); left ${opts.target} untouched.`);
    } else {
      if (res.backupPath) {
        console.log(`Backed up existing Zed settings to ${res.backupPath}`);
      }
      const parts = [
        ...res.added.map((k) => `added ${k}`),
        ...(res.updated || []).map((k) => `updated ${k}`),
      ];
      console.log(`${opts.dryRun ? "[dry-run] Would merge" : "Merged"} into ${opts.target}: ${parts.join(", ")} (existing theme, fonts, models, and servers preserved).`);
    }
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
