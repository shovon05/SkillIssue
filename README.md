# SkillIssue

One folder. Every agent. Always current.

SkillIssue keeps all 356 AI coding-agent skills in a single universal directory — `~/.agents/skills/` — and links every agent host to it. Install once, and Zed, Antigravity, Claude Code, Codex, Cursor, OpenCode and friends all read the same skills. Updates flow in on their own: upstream change → this repo → your machine.

## Get everything running

Needs macOS or Linux, `git`, and Node.js 20 or newer.

```bash
git clone https://github.com/shovon05/SkillIssue.git
cd SkillIssue
./install.sh --all --link-skills
```

That one command does all of it:

- puts 356 skills into `~/.agents/skills/` (symlinked to this clone, stored once)
- links them into every detected agent's own skills folder — Claude Code, Cursor, OpenCode, Amp, Windsurf, Continue — and builds Antigravity's catalog
- installs the `agy-fast` MCP server, its routing rule, and checks/installs `ripgrep` (`rg`) for fast search
- merges the Antigravity + `agy-fast` servers into Zed settings, safely, with a backup (fresh installs also get the tuned Ayu/Catppuccin/Material + native SF Mono defaults)
- schedules the background updater (macOS LaunchAgent, every 20 hours)
- schedules the background updater (macOS LaunchAgent, every 20 hours)

Hosts that read `~/.agents/skills/` directly — Codex and Zed among them — need no linking at all; they simply find the skills there.

> [!TIP]
> Want to see every change before anything touches disk? Run `./install.sh --all --link-skills --dry-run` first.

## How it fits together

```text
~/.agents/skills/                  <-- the one canonical folder (356 skills)
   ├── read directly by Codex, Zed, and other universal hosts
   ├── symlinked into Claude Code / Cursor / OpenCode / … by --link-agents
   └── synced into ~/.gemini/config/skills/ for Antigravity
        (6 core skills up front, the other 350 in global-skills-catalog/library/)

Zed ── forwards agy-fast MCP tools ──▶ Antigravity ACP
```

The updater lives in that same folder — `~/.agents/skills/universal-updater.sh` — next to the skills it maintains. Per-project skills work in reverse: drop a folder with a `SKILL.md` into `<project>/.agents/skills/` and universal hosts pick it up for that project only.

## Updates just flow

Three steps, none of them manual:

1. **Upstream → repo.** A GitHub Action runs daily, syncs the changed skills from their parents (below), runs the full test suite, and commits only when tests pass.
2. **Repo → clone.** The scheduled updater fast-forward-pulls this clone. A clone with local changes is skipped, never overwritten.
3. **Clone → agents.** Symlink installs are live the moment the pull lands; copy installs re-run the installer. Either way, agent links for new skills are refreshed and Antigravity's catalog re-syncs. Everything updates inside `~/.agents/skills/`.

On Linux, schedule the same script with cron: `0 */20 * * * ~/.agents/skills/universal-updater.sh`.

**By hand, anytime:**

```bash
node scripts/update-upstream-skills.mjs --check    # has any parent moved?
node scripts/update-upstream-skills.mjs --dry-run  # preview the sync
~/.agents/skills/universal-updater.sh              # pull + propagate now
```

## Copy it, or link it

The one-command setup above uses symlink mode. Copy mode (`./install.sh`) stores independent copies in `~/.agents/skills/` instead — choose it when the clone may be moved or deleted afterwards. Custom skills, `rules/*.local.md`, and your Zed themes/fonts/models are preserved in both modes.

| Flag | Effect |
| :--- | :--- |
| `--all` | Everything: skills, Gemini/Antigravity, Claude core skills, agent links, Zed, `ripgrep`, LaunchAgent |
| `--with-rg` | Ensure `ripgrep` (`rg`) is installed for fast search (Node fallback works without it) |
| `--link-skills` | Symlink `~/.agents/skills/` into the clone (single copy, pull-to-update) |
| `--link-agents` | Link the canonical skills into detected agents' own folders |
| `--skills-only` | Skills only, skip the Gemini/Antigravity setup |
| `--dry-run` | Preview everything, change nothing |

## Check it worked

```bash
node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor   # MCP health
node --test tests/*.test.mjs                                        # repo test suite
```

Then open Zed, confirm `agy-fast` is green under MCP Servers, and start a **new** Antigravity ACP thread.

## Where the skills came from

356 skills, four parents — recorded per-skill in [`config/agents/.skill-lock.json`](config/agents/.skill-lock.json), listed in [`guides/skill-parents.md`](guides/skill-parents.md):

| Parent | Skills | Locked commit |
| :--- | ---: | :--- |
| [`G1Joshi/Agent-Skills`](https://github.com/G1Joshi/Agent-Skills) | 350 | `6a74cf0` |
| [`vercel-labs/agent-skills`](https://github.com/vercel-labs/agent-skills) | 3 | `5a37a63` |
| [`anthropics/skills`](https://github.com/anthropics/skills) | 2 | `6e83444` |
| [`supabase/agent-skills`](https://github.com/supabase/agent-skills) | 1 | `c9be0e9` |

Local to this repo: `global-skills-catalog` and `system/run-workflow`. The `agy-fast` plugin comes from [`INK-Q/agy-fast`](https://github.com/INK-Q/agy-fast) and updates itself.

<details>
<summary>Guides, layout, and fine print</summary>

**Guides**

- [Skill Parents](guides/skill-parents.md) — every skill's parent, commit, and area
- [Zed + Antigravity + `agy-fast` Setup](guides/zed-antigravity-agy-fast-setup.md) — architecture, routing, verification prompt
- [Troubleshooting](guides/troubleshooting.md) — 15 real-world issues and fixes
- [Storage Architecture & Policy](guides/storage-architecture.md) — deduplication, symlink trade-offs, safe cleanup
- [Git Workflow Guide](guides/git-workflow-guide.md) — fork & branch collaboration
- [`agy-fast` Plugin Docs](plugins/agy-fast/README.md) — upstream plugin documentation

**Layout**

```text
SkillIssue/
├── install.sh                        # the one-command installer
├── skills/                           # 356 skills from 4 parents (+ catalog, system/)
├── guides/                           # setup, troubleshooting, storage, parents
├── plugins/agy-fast/                 # bundled MCP server
├── .github/workflows/                # daily parent-sync Action (tests gate commits)
├── config/
│   ├── agents/.skill-lock.json       # parent, commit & hash per skill
│   ├── gemini/                       # routing rule, sync script, updater template
│   ├── launchd/                      # macOS LaunchAgent template
│   └── zed/                          # Zed settings template & snippet
├── scripts/                          # update-upstream-skills.mjs, Zed merge, restore
├── site/                             # landing page
└── tests/                            # installer, sync, MCP, docs tests
```

Zero API keys, tokens, personal paths, or session data in this repo. Re-sync any time with `node ~/.gemini/config/sync-global-skills.mjs` — it preserves symlinks and custom skills.

</details>
