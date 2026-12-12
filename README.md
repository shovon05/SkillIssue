# SkillIssue

Install once. Link everywhere.

SkillIssue puts **356 AI coding-agent skills**, the **`agy-fast`** MCP server, a global routing rule, and **Zed + Antigravity (ACP)** wiring on a machine — from one clone, stored once, and shared by every agent host that reads the universal skills directory. No hundreds of duplicated folders, no MCP init fights, and upstream updates travel in one auditable chain: **parent repo → this repo → your machine**.

**Who this is for:** developers using Zed, Google Antigravity, Claude Code, Codex, Cursor, OpenCode, or another agent host who want the same reproducible, non-destructive setup on every machine and project.

---

## Install

Needs macOS or Linux, `git`, and Node.js 20 or newer. No global `npm install -g agy-fast`, and Zed ACP needs no separate `agy` CLI.

```bash
git clone https://github.com/shovon05/SkillIssue.git
cd SkillIssue
./install.sh --with-zed --link-skills   # the setup described below
./install.sh --dry-run                  # preview every change first, if you prefer
```

## What lands on your machine

```text
SkillIssue/skills/ (356 skills)
   ├── copy (default) OR symlink (--link-skills)
   ▼
~/.agents/skills/                   <-- canonical, agent-neutral collection
   └── symlinked via sync-global-skills.mjs (no physical duplication)
   ▼
~/.gemini/config/skills/            <-- 6 core skills + global-skills-catalog (350 in library/)

Zed (~/.config/zed/settings.json)
   ├── agent_servers.antigravity-acp   ("type": "registry", no agy CLI needed)
   ├── context_servers.agy-fast        (node ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs)
   └── forwards agy-fast MCP tools ──▶ Antigravity ACP + ~/.gemini/config/rules/agy-fast-routing.md
```

| Piece | Lands at | What it does |
| :--- | :--- | :--- |
| 356 skills | `~/.agents/skills/` | The canonical collection every agent below reads from |
| `agy-fast` v0.3.4 | `~/.gemini/config/plugins/agy-fast/` | Zero-dependency MCP server: `batch_search`, `quick_outline`, `read_slices`, `apply_edits`, `run_checks` (Node fallback when `ripgrep` is absent) |
| Routing rule | `~/.gemini/config/rules/agy-fast-routing.md` | Tells Antigravity ACP to prefer batched `agy-fast` calls and keep simple reads/edits native |
| Zed servers | `~/.config/zed/settings.json` | JSONC-safe merge (`--with-zed`) with a `.bak` backup; your themes, fonts, models, and other servers stay untouched |
| Updater | `~/.agents/skills/universal-updater.sh` | Pulls this repo and re-syncs on a schedule (see [How updates travel](#how-updates-travel-parent--repo--your-machine)) |

---

## One universal directory, every agent

There is exactly **one physical skills directory**: `~/.agents/skills/`. Everything else is a view onto it. Hosts fall into three groups:

1. **Read the universal directory directly.** Agents whose global (and usually project-level) skills directory *is* `.agents/skills` — Codex and Zed among them — need nothing extra. Install once and they see all 356 skills.
2. **Have their own global directory.** Claude Code (`~/.claude/skills`), Cursor (`~/.cursor/skills`), OpenCode (`~/.config/opencode/skills`), Amp (`~/.config/agents/skills`), Windsurf (`~/.codeium/windsurf/skills`), Continue (`~/.continue/skills`) and similar hosts keep their own folder. Link the canonical entries into it — symlinks, never copies.
3. **Antigravity / Gemini.** Its folder is `~/.gemini/config/skills/`, handled by the built-in sync: 6 core skills directly discoverable, the other 350 behind `global-skills-catalog/library/` so context budgets are not flooded. You do nothing; `install.sh` runs `sync-global-skills.mjs`.

(`--claude` also handles group 2 for Claude Code by installing the 6 core skills there. To give Claude Code — or any group-2 host — the full collection, link every folder:)

```bash
# Example for Claude Code. Swap in any agent's global skills directory.
mkdir -p ~/.claude/skills
for d in ~/.agents/skills/*/; do
  name="$(basename "$d")"
  [ -e ~/.claude/skills/"$name" ] || ln -s "$d" ~/.claude/skills/"$name"
done
```

The loop skips names that already exist, so your own custom skills in that directory are never overwritten, and re-running it after an update only adds what is new. In symlink mode those links resolve into the SkillIssue clone, so a `git pull` is the whole update.

The updater also lives there: `~/.agents/skills/universal-updater.sh` is the one scheduled job that keeps the whole directory current (see [How updates travel](#how-updates-travel-parent--repo--your-machine)). Everything — skills, sync, updates — hangs off this single directory; a pre-existing schedule still pointing at the old `~/.gemini/config/universal-updater.sh` path lands on a shim that forwards here.

**Per-project skills** work the same way in reverse: drop a folder with a `SKILL.md` into `<project>/.agents/skills/` and universal hosts discover it for that project only, without touching the global collection.

> [!NOTE]
> Agent directory paths above mirror the agent registry of the [`skills`](https://www.npmjs.com/package/skills) CLI (v1.9), which is also the tool that originally fetched the parents below. If a host changes its directory, the generic recipe still applies: link `~/.agents/skills/*` into whatever folder it scans.

---

## Where every skill came from

356 skills, 4 parents. The machine-readable record — parent, exact commit, path inside the parent, and folder hash for every single skill — is [`config/agents/.skill-lock.json`](config/agents/.skill-lock.json); the human-readable list is [`guides/skill-parents.md`](guides/skill-parents.md).

| Parent | Skills | Covers | Locked commit |
| :--- | ---: | :--- | :--- |
| [`G1Joshi/Agent-Skills`](https://github.com/G1Joshi/Agent-Skills) | 350 | ai-ml, architecture, databases, devops, frameworks, languages, mobile, security, testing, tools | `6a74cf0` |
| [`vercel-labs/agent-skills`](https://github.com/vercel-labs/agent-skills) | 3 | `web-design-guidelines`, `vercel-composition-patterns`, `vercel-react-best-practices` | `5a37a63` |
| [`anthropics/skills`](https://github.com/anthropics/skills) | 2 | `frontend-design`, `webapp-testing` | `6e83444` |
| [`supabase/agent-skills`](https://github.com/supabase/agent-skills) | 1 | `supabase-postgres-best-practices` | `c9be0e9` |

Local to this repo, with no upstream parent: `global-skills-catalog` (the index that exposes the 350 non-core skills progressively) and `system/run-workflow`. The bundled `agy-fast` plugin comes from [`INK-Q/agy-fast`](https://github.com/INK-Q/agy-fast) at the version pinned in `plugins/agy-fast/plugin.json`, and updates through its own updater rather than the skills sync.

---

## How updates travel: parent → repo → your machine

A skill changes in exactly one upstream repo. From there it reaches you in two hops, and neither hop can skip the repo — so what runs on your machine is always a reviewed, tested snapshot, traceable to a commit in this repository.

```text
parent repo publishes a change
        │  daily GitHub Action: scripts/update-upstream-skills.mjs
        ▼
this repo ── sync skills/ + .skill-lock.json, tests must pass, then commit
        │  launchd every 20h (macOS) / cron (Linux): universal-updater.sh
        ▼
your machine ── git pull --ff-only in the clone, then re-sync / reinstall
```

**Hop 1 — parent to repo.** [`.github/workflows/update-upstream-skills.yml`](.github/workflows/update-upstream-skills.yml) runs daily (and on demand). It clones each parent at its `HEAD`, copies over the skill folders that actually changed, refreshes each lock entry's commit and `skillFolderHash` (the git tree SHA of the folder, the same value the `skills` CLI stores), regenerates [`guides/skill-parents.md`](guides/skill-parents.md), runs the full test suite, and commits only if everything passes. A bad upstream change fails the run and never lands.

**Hop 2 — repo to machine.** `universal-updater.sh` lives in the canonical directory itself — `~/.agents/skills/universal-updater.sh`, next to the skills it maintains — and first fast-forward-pulls the clone whose path `install.sh` recorded in `~/.agents/.skillissue-repo`, then propagates: in symlink mode the links already see the new files; in copy mode it re-runs `install.sh` from the pulled clone, which preserves custom skills and `rules/*.local.md`. It finishes with the `agy-fast` self-update and the Gemini re-sync, and logs to `~/.gemini/cache/universal-updater.log`.

> [!IMPORTANT]
> The pull is `--ff-only` and is skipped entirely when the clone has local changes. Your fork, your edits, and your diverged history are never overwritten by an update.

**Doing it by hand** works the same way, in the same order:

```bash
node scripts/update-upstream-skills.mjs --check     # has any parent moved? (exit 1 = drift)
node scripts/update-upstream-skills.mjs --dry-run   # preview the sync, write nothing
node scripts/update-upstream-skills.mjs             # sync skills/ + lockfile + parents guide
node --test tests/*.test.mjs                        # verify before committing

~/.agents/skills/universal-updater.sh              # on a user machine: pull + propagate now
```

On Linux there is no launchd, so schedule the same script with cron — every 20 hours, matching the macOS LaunchAgent (`./install.sh --with-launchd`):

```cron
0 */20 * * * ~/.agents/skills/universal-updater.sh
```

One honest edge: if the clone was deleted after a copy-mode install (the portable setup), there is nothing to pull. The updater then falls back to `skills update -g -y`, which updates `~/.agents/skills/` straight from the parents using the lockfile — convenient, but outside the reviewed chain above.

---

## Copy mode or symlink mode

| | Copy mode *(default `./install.sh`)* | Symlink mode (`./install.sh --link-skills`) |
| :--- | :--- | :--- |
| Stored in `~/.agents/skills/` | Independent copies | Symlinks into your SkillIssue clone |
| Clone afterwards | Can be moved or deleted freely | Must stay; updates arrive by `git pull` |
| Best when | One-off portable setup on a machine you will not sync again | You keep the clone and want zero-duplication updates |

Either way, `~/.gemini/config/skills/` is built with symlinks, custom non-SkillIssue skills are preserved, and `rules/*.local.md` plus `~/.agents/.skill-lock.json` are left alone.

### Common flags

```bash
./install.sh --skills-only            # only ~/.agents/skills/, skip ~/.gemini config
./install.sh --link-skills --with-zed # symlink skills + non-destructive Zed merge
./install.sh --claude                 # also install the 6 core skills to ~/.claude/skills/
./install.sh --with-launchd           # (macOS) 20h background updater LaunchAgent
./install.sh --all                    # Gemini + Zed + (macOS) LaunchAgent
./install.sh --dry-run                # preview changes without modifying disk
```

## Verify your setup

1. **MCP and SessionStart health:**
   ```bash
   node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor
   ```
2. **Zed + Antigravity ACP:** confirm `agy-fast` shows a green indicator in Zed's MCP Servers, open a **new** Antigravity ACP thread, and run the [automatic routing verification prompt](guides/zed-antigravity-agy-fast-setup.md#reproducible-verification-prompt).
3. **Repo test suite** (inside the clone): `node --test tests/*.test.mjs`

---

## Documentation

| Guide | What it covers |
| :--- | :--- |
| [Skill Parents](guides/skill-parents.md) | Every skill's upstream parent, locked commit, and area — generated from the lockfile |
| [Zed + Antigravity + `agy-fast` Setup](guides/zed-antigravity-agy-fast-setup.md) | Architecture, integration paths, Zed JSON merge, automatic routing, progressive discovery |
| [Troubleshooting](guides/troubleshooting.md) | 15 real-world issues (`agy-fast_fast` init error, missing `agy` CLI, ACP commands, symlinks, Zed settings, updates) |
| [Storage Architecture & Policy](guides/storage-architecture.md) | Deduplication policy, symlink vs copy trade-offs, cache vs runtime dirs, protecting history |
| [Git Workflow Guide](guides/git-workflow-guide.md) | Fork & branch collaboration workflow |
| [`agy-fast` Plugin Docs](plugins/agy-fast/README.md) | Upstream plugin documentation, benchmarks, and native rule reference |

## Repository layout

```text
SkillIssue/
├── install.sh                              # safe cross-platform installer (copy & --link-skills)
├── skills/                                 # 356 skills from 4 parents + catalog + system/
├── guides/                                 # setup, troubleshooting, storage, skill parents
├── plugins/agy-fast/                       # bundled agy-fast MCP server (INK-Q/agy-fast)
├── .github/workflows/                      # daily parent-sync Action (tests gate the commit)
├── config/
│   ├── agents/.skill-lock.json             # parent, commit & hash for every skill
│   ├── gemini/rules/agy-fast-routing.md    # global routing rule for Zed ACP
│   ├── gemini/sync-global-skills.mjs       # idempotent symlink-preserving catalog sync
│   ├── gemini/universal-updater.sh         # updater template; installed into ~/.agents/skills/
│   ├── launchd/                            # macOS LaunchAgent template (20h cadence)
│   └── zed/                                # full template + minimal context-servers snippet
├── scripts/
│   ├── update-upstream-skills.mjs          # sync skills/ from parents (--check/--dry-run)
│   ├── merge-zed-settings.mjs              # JSONC-safe non-destructive Zed settings merger
│   └── restore-machine.sh                  # wrapper delegating to install.sh
├── site/                                   # landing page (site/index.html)
└── tests/                                  # installer, sync, MCP, and docs tests
```

## Privacy & maintenance

- Zero API keys, tokens, personal home paths, or private session transcripts/databases in this repository.
- Re-syncs never replace symlinks or custom skills: `node ~/.gemini/config/sync-global-skills.mjs` is safe to run any time.
- Every automatically-synced skill traces back to a parent commit in `config/agents/.skill-lock.json` — if a parent update looks wrong, that file and the sync commit are the whole story.
