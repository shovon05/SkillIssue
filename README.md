# SkillIssue

> **Personal Convenience & Accessibility Repository**  
> This repository is built and maintained **for my own convenience** so that all of my AI coding agent skills, workflow guides, rules, plugins, and machine-level configurations live in one centralized place with easy accessibility across machines, editors, and terminals.  
> Anyone else is also welcome to clone and import it in one command!

Instead of hunting through hidden dot-directories (`~/.agents/`, `~/.gemini/`, `~/.config/`, `~/Library/LaunchAgents/`) or reinstalling hundreds of skills from scratch on a new setup, everything is backed up, portable (no personal credentials or hardcoded paths), and ready to import on macOS or Linux.

---

## Quick Import (Anyone Can Use This)

Clone the repository and run [`install.sh`](install.sh):

```bash
git clone https://github.com/shovon05/SkillIssue.git
cd SkillIssue

# Default: import 356 skills to ~/.agents/skills/ + agy-fast plugin & catalog sync to ~/.gemini/config/
./install.sh
```

### Import Options

```bash
# 1. Only import the 356 skills into ~/.agents/skills/ (great for Codex, Cursor, Copilot, OpenCode, etc.)
./install.sh --skills-only

# 2. Also copy the 6 core skills into ~/.claude/skills/ for Claude Code
./install.sh --skills-only --claude

# 3. Full setup including Zed editor agent settings (backs up existing settings.json)
./install.sh --with-zed

# 4. macOS only: also install the 20-hour background LaunchAgent auto-updater
./install.sh --with-launchd

# 5. Import everything supported on your OS
./install.sh --all
```

> **Note:** `install.sh` is non-destructive to any unrelated custom skills you already have in `~/.agents/skills/` and automatically backs up an existing `~/.config/zed/settings.json` before replacing it.

---

## Repository Structure

```text
SkillIssue/
├── README.md                                  # You are here
├── install.sh                                 # Cross-platform (macOS & Linux) one-command importer
├── skills/                                    # All 356+ installed skills, system skills & catalog index
│   ├── global-skills-catalog/                 # Master catalog SKILL.md + full index.md of 350 skills
│   ├── system/run-workflow/                   # Dynamic Python workflow orchestration skill
│   ├── frontend-design/                       # Core UI/frontend design skill (anthropics/skills)
│   ├── webapp-testing/                        # Core Playwright testing skill (anthropics/skills)
│   ├── vercel-composition-patterns/           # React composition skill (vercel-labs/agent-skills)
│   ├── vercel-react-best-practices/           # React/Next.js performance skill (vercel-labs/agent-skills)
│   ├── web-design-guidelines/                 # Web UI/UX audit skill (vercel-labs/agent-skills)
│   ├── supabase-postgres-best-practices/      # Postgres/Supabase skill (supabase/agent-skills)
│   └── <350 specialized domain skills>/       # Full stack library (G1Joshi/Agent-Skills)
├── guides/                                    # Quick-access agent rules & workflow guides
│   ├── AGENTS.md                              # agy-fast tool routing & latency hygiene rules
│   ├── AGENTS.local.md                        # Always-on global skills usage rule
│   └── git-workflow-guide.md                  # Generic Fork & Branch Git/GitHub team workflow guide
├── plugins/
│   └── agy-fast/                              # Complete agy-fast (v0.3.4) Antigravity MCP & hook plugin
├── config/                                    # Portable machine-level agent, sync, updater & editor templates
│   ├── agents/.skill-lock.json                # Lockfile tracking sources & hashes for all 356 skills
│   ├── gemini/sync-global-skills.mjs          # Syncs ~/.agents/skills -> ~/.gemini/config/skills
│   ├── gemini/universal-updater.sh            # Auto-updater for agy-fast, global skills & catalog
│   ├── gemini/antigravity-acp-settings.json   # Antigravity ACP auth config template
│   ├── gemini/agy-fast-cache-config.json      # agy-fast auto-update cache config template
│   ├── launchd/com.antigravity.universal-updater.plist  # macOS LaunchAgent template (runs every 20h)
│   └── zed/settings.json                      # Zed editor, model, and ACP agent server settings
└── scripts/
    └── restore-machine.sh                     # Wrapper calling ../install.sh
```

---

## Quick Access

### Core & System Skills
| Skill | Source | Purpose | Link |
| :--- | :--- | :--- | :--- |
| `global-skills-catalog` | Local / Generated | Master entrypoint + searchable index of all 350 stack skills | [SKILL.md](skills/global-skills-catalog/SKILL.md) · [index.md](skills/global-skills-catalog/index.md) |
| `run-workflow` | System | Multi-agent Python workflow orchestration (`run_workflow`) | [SKILL.md](skills/system/run-workflow/SKILL.md) |
| `frontend-design` | `anthropics/skills` | Distinctive, production-grade frontend UI design | [SKILL.md](skills/frontend-design/SKILL.md) |
| `webapp-testing` | `anthropics/skills` | Local web app verification & Playwright testing | [SKILL.md](skills/webapp-testing/SKILL.md) |
| `vercel-react-best-practices` | `vercel-labs/agent-skills` | React & Next.js performance optimization rules | [SKILL.md](skills/vercel-react-best-practices/SKILL.md) |
| `vercel-composition-patterns` | `vercel-labs/agent-skills` | Scalable React composition & component APIs | [SKILL.md](skills/vercel-composition-patterns/SKILL.md) |
| `web-design-guidelines` | `vercel-labs/agent-skills` | Web Interface Guidelines & accessibility review | [SKILL.md](skills/web-design-guidelines/SKILL.md) |
| `supabase-postgres-best-practices` | `supabase/agent-skills` | Postgres schema, RLS, indexing & query best practices | [SKILL.md](skills/supabase-postgres-best-practices/SKILL.md) |

> Browse the complete list of all **350** specialized language, framework, database, cloud, DevOps, security, testing, and AI/ML skills in [skills/global-skills-catalog/index.md](skills/global-skills-catalog/index.md).

---

### Guides, Agent Rules & Technical Docs
- **[guides/AGENTS.md](guides/AGENTS.md)** — `agy-fast` tool routing, batching, context/cache hygiene, and swarm worker guidelines.
- **[guides/AGENTS.local.md](guides/AGENTS.local.md)** — Portable `always_on` rule instructing agents to consult `~/.gemini/config/skills/global-skills-catalog/` before implementing.
- **[guides/git-workflow-guide.md](guides/git-workflow-guide.md)** — Generic Fork & Branch Git/GitHub collaboration workflow guide.
- **[plugins/agy-fast/README.md](plugins/agy-fast/README.md)** — Documentation for the `agy-fast` MCP & `SessionStart` accelerator plugin.
- **[plugins/agy-fast/docs/ANALYSIS_REPORT.md](plugins/agy-fast/docs/ANALYSIS_REPORT.md)** & **[SAFETY_MONITOR_ANALYSIS.md](plugins/agy-fast/docs/SAFETY_MONITOR_ANALYSIS.md)** — Deep-dive latency & safety monitor reports.

---

### Manual Sync / Update Anytime

```bash
# Update all global skills via skills CLI (requires `npm i -g skills`)
skills update -g -y

# Re-sync ~/.agents/skills -> ~/.gemini/config/skills & rebuild catalog index
node ~/.gemini/config/sync-global-skills.mjs
```

---

## Privacy & Security

- Zero API keys, tokens, GitHub credentials (`~/.config/gh/hosts.yml`), session logs, or local databases are included.
- All hardcoded local user paths (`/Users/...`) and private project references have been removed or templatized (`~` / `__HOME__`) so anyone can safely import and use this repository.
