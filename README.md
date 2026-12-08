# SkillIssue

A portable, storage-efficient toolkit for installing, sharing, and troubleshooting AI coding-agent skills, the **`agy-fast`** MCP server, global routing rules, and **Zed + Antigravity (ACP)** editor configurations.

**Who should use this:** Developers using **Zed Editor**, **Google Antigravity** (ACP External Agent or Desktop/IDE), **Claude Code**, **Codex**, or other agent hosts who want a single reproducible, non-destructive setup across machines and projects—without duplicating hundreds of skill directories or fighting MCP initialization and routing quirks.

---

## What It Installs & How the Pieces Fit Together

```text
SkillIssue/skills/ (356 skills)
   ├── copy (default) OR symlink (--link-skills)
   ▼
~/.agents/skills/                   <-- Canonical global skill collection
   └── symlinked via sync-global-skills.mjs (no physical duplication)
   ▼
~/.gemini/config/skills/            <-- 6 direct core skills + global-skills-catalog (350 in library/)

Zed (~/.config/zed/settings.json)
   ├── agent_servers.antigravity-acp   ("type": "registry", no agy CLI needed)
   ├── context_servers.agy-fast        (node ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs)
   └── forwards `agy-fast` MCP tools ──▶ Antigravity ACP + ~/.gemini/config/rules/agy-fast-routing.md
```

- **Global skills (`~/.agents/skills/` + `~/.gemini/config/skills/`):** `6` always-discoverable core skills plus `global-skills-catalog` indexing `350` specialized domain skills (`library/<name>/SKILL.md`) via symlinks.
- **`agy-fast` plugin (`~/.gemini/config/plugins/agy-fast/`):** Bundled `v0.3.4` zero-dependency MCP server exposing `batch_search`, `quick_outline`, `read_slices`, `apply_edits`, and `run_checks` (with Node.js fallback if `ripgrep` is absent).
- **Global routing rule (`~/.gemini/config/rules/agy-fast-routing.md`):** Instructs Antigravity ACP to automatically use Zed's forwarded **`agy-fast`** MCP server for batched operations while keeping simple reads/edits on native tools.
- **Non-destructive Zed integration (`--with-zed`):** Safely merges `context_servers.agy-fast` and `agent_servers.antigravity-acp` into `~/.config/zed/settings.json` (JSONC-aware, creates a `.bak` backup, preserves your themes, fonts, models, and existing servers).

---

## One-Command Install

**Prerequisites:** macOS or Linux, `git`, and **Node.js >= 20** (no global `npm install -g agy-fast` and no separate `agy` CLI required for Zed ACP).

```bash
git clone https://github.com/shovon05/SkillIssue.git
cd SkillIssue
./install.sh --with-zed
```

### Copy Mode vs. Symlink Mode

| Mode | Command | How `~/.agents/skills/` Is Stored | Best When |
| :--- | :--- | :--- | :--- |
| **Copy mode** *(default)* | `./install.sh` | Independent copies under `~/.agents/skills/` | You want a portable setup and may move or delete the `SkillIssue` clone later |
| **Symlink mode** | `./install.sh --link-skills` | Symlinks to your `SkillIssue/skills/` clone | You keep the clone and want Git-tracked, zero-duplication updates |

In **both** modes, `sync-global-skills.mjs` exposes `~/.gemini/config/skills/` using **symlinks** by default (zero duplicate copies), preserves your custom non-SkillIssue skills, preserves `rules/*.local.md`, and preserves `~/.agents/.skill-lock.json`.

### Common Install Flags

```bash
./install.sh --skills-only            # Only install 356 skills -> ~/.agents/skills/
./install.sh --link-skills --with-zed # Symlink skills + non-destructive Zed settings merge
./install.sh --claude                 # Also install the 6 core skills -> ~/.claude/skills/
./install.sh --with-launchd           # (macOS) Install 20h background LaunchAgent updater
./install.sh --dry-run                # Preview changes without modifying disk
```

---

## Verify Your Setup

1. **Check `agy-fast` MCP & `SessionStart` health:**
   ```bash
   node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor
   ```
2. **Verify Zed + Antigravity ACP:** Open Zed, confirm `agy-fast` shows a green indicator in MCP Servers, open a **new** Antigravity ACP thread, and run the [automatic routing verification prompt](guides/zed-antigravity-agy-fast-setup.md#reproducible-verification-prompt).
3. **Run SkillIssue's isolated test suite (inside this repo):**
   ```bash
   node --test tests/*.test.mjs
   ```

---

## Documentation

| Guide | What It Covers |
| :--- | :--- |
| **[Zed + Antigravity + `agy-fast` Setup Guide](guides/zed-antigravity-agy-fast-setup.md)** | Complete architecture, 4 integration paths, `agy-fast` vs `agy-fast_fast`, Zed JSON merge, automatic routing, progressive skill discovery, and step-by-step setup |
| **[Troubleshooting Guide](guides/troubleshooting.md)** | Diagnosing & fixing 15 real-world issues (`agy-fast_fast` init error, `invalid character 'R'`, missing `agy` CLI, ACP slash commands, symlinks, Zed settings, updates) |
| **[Storage Architecture & Policy](guides/storage-architecture.md)** | Deduplication policy, symlink vs copy trade-offs, npm cache vs runtime dirs, and protecting conversation history |
| **[Git Workflow Guide](guides/git-workflow-guide.md)** | Fork & Branch Git/GitHub collaboration workflow |
| **[`agy-fast` Plugin Docs](plugins/agy-fast/README.md)** | Upstream `agy-fast` documentation, benchmarks, and native rule reference ([`guides/AGENTS.md`](guides/AGENTS.md)) |

---

## Repository Layout

```text
SkillIssue/
├── install.sh                               # Safe cross-platform installer (copy & --link-skills modes)
├── skills/                                  # 356 skills + global-skills-catalog + system/run-workflow
├── guides/                                  # Setup, troubleshooting, storage, Git & rule docs
├── plugins/agy-fast/                        # Bundled agy-fast v0.3.4 plugin & MCP server
├── config/
│   ├── agents/.skill-lock.json              # Skill source & hash lockfile
│   ├── gemini/rules/agy-fast-routing.md     # Concise Zed ACP global routing rule
│   ├── gemini/sync-global-skills.mjs        # Idempotent symlink-preserving skill catalog sync
│   ├── gemini/universal-updater.sh          # Safe updater script
│   ├── launchd/                             # macOS LaunchAgent template
│   └── zed/                                 # Zed full template + minimal context_servers snippet
├── scripts/
│   ├── merge-zed-settings.mjs               # JSONC-safe non-destructive Zed settings merger
│   └── restore-machine.sh                   # Wrapper delegating to install.sh
└── tests/                                   # Automated installer, sync, MCP, and docs tests
```

---

## Privacy & Maintenance

- Zero API keys, tokens, personal home paths (`/Users/<name>`), or private session transcripts/databases are stored in this repository.
- Run `node ~/.gemini/config/sync-global-skills.mjs` anytime to re-sync skills without replacing symlinks or custom skills.
