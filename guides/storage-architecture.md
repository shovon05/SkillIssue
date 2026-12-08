# Storage Architecture & Efficiency Policy

SkillIssue is designed around **minimal disk usage, zero unnecessary duplication, and strict preservation of user data**.

---

## 1. Core Storage Policy

1. **One canonical physical skill source:**
   - In **symlink mode** (`./install.sh --link-skills`), the Git clone (`SkillIssue/skills/`) is the single physical copy of all 356 skills.
   - In **copy mode** (`./install.sh`, default), `~/.agents/skills/` holds the single portable physical copy (safe even if you delete the clone).
2. **Symlink-based runtime access in `~/.gemini/config/skills/`:**
   - `sync-global-skills.mjs` defaults to **symlink mode**, exposing 6 direct core symlinks + 350 `global-skills-catalog/library/` symlinks pointing back to `~/.agents/skills/`.
   - **Copy fallback** (`--mode copy`) is used only when requested or when the filesystem/OS denies symlinks (`EPERM` / `ENOTSUP` / `EXDEV`), and skips unchanged skill directories rather than re-copying them.
3. **One `agy-fast` plugin installation:**
   - Installed once at `~/.gemini/config/plugins/agy-fast/`.
   - Do **not** run `npm install -g agy-fast` or keep extra duplicate copies.
4. **No duplicated global rules:**
   - Keep only the concise Zed ACP routing rule at `~/.gemini/config/rules/agy-fast-routing.md`.
   - Keep `plugins/agy-fast/rules/AGENTS.md` (native plugin) and `rules/AGENTS.local.md` (personal skill catalog reminder) inside the plugin directory rather than copying them across multiple global rule files.
5. **No full skill-library dumps into Antigravity's direct slot:**
   - Only 6 core skills + `global-skills-catalog` sit at the top level of `~/.gemini/config/skills/`, preventing context bloat and catalog-budget exhaustion.
6. **Never auto-delete user history or databases:**
   - SkillIssue **never** deletes conversation transcripts, session logs, Antigravity databases, or unrelated user skills/rules.

---

## 2. Five Storage Categories (Do Not Confuse Them)

| Category | Typical Location | Purpose | Safe to Clean? |
| :--- | :--- | :--- | :--- |
| **1. Git-managed source files** | `<repo>/SkillIssue/` | Version-controlled skills, scripts, guides, plugin bundle, and config templates | Keep if using `--link-skills`; optional after copy install |
| **2. Physical runtime installation** | `~/.agents/skills/` (copy mode), `~/.gemini/config/plugins/agy-fast/` | Live runtime files used by agents and Zed MCP | **Keep** (managed by `install.sh` / `install.mjs`) |
| **3. Symbolic links** | `~/.gemini/config/skills/<core>`, `.../library/<skill>`, and `~/.agents/skills/*` (`--link-skills`) | Zero-copy pointers between directories | **Keep**; repair with `install.sh` / `sync-global-skills.mjs` |
| **4. npm / npx cache** | `~/.npm/_npx/` | Temporary download cache created by `npx -y agy-fast install` | **Optional safe cleanup** when no `npx` command is running (`rm -rf ~/.npm/_npx`) |
| **5. Agent conversation & transcript storage** | `~/.gemini/antigravity*/`, `~/.gemini/antigravity-acp/` | Your personal chat history, session transcripts, OAuth/ACP state | **Never auto-delete.** Keep untouched. |

---

## 3. Optional Safe Cleanup Commands

Only clean **disposable package caches** if you need to reclaim space—never touch conversation databases or history automatically:

```bash
# Optional: clear temporary npx cache (will re-download if you run npx again)
rm -rf ~/.npm/_npx

# Optional: inspect SkillIssue / skill disk usage without modifying anything
du -sh ~/.agents/skills ~/.gemini/config/skills ~/.gemini/config/plugins/agy-fast 2>/dev/null
```

If you previously ran the old copy-based synchronizer and want to deduplicate `~/.gemini/config/skills/` immediately:

```bash
node ~/.gemini/config/sync-global-skills.mjs --mode symlink
```
