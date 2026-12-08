# Troubleshooting Guide: Zed, Antigravity ACP, `agy-fast`, and Skills

Each issue below follows a consistent diagnostic structure and clearly distinguishes **`[Verified]`** fixes (directly tested and confirmed) from **`[Environment-dependent]`** or **`[Theoretical]`** guidance.

---

## 1. `agy` command not found when the separate CLI is not installed

- **Symptom:** Running `agy --version` or `agy plugin list` in a terminal prints `command not found: agy`.
- **Likely cause:** You are using Antigravity through **Zed's External Agents Registry (ACP)** or **Antigravity Desktop/IDE**, without having installed the standalone `agy` CLI binary.
- **How to diagnose:**
  ```bash
  command -v agy || echo "Standalone agy CLI not installed"
  node -v
  node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor
  ```
- **Verified fix:** `[Verified]` Nothing is broken if your target is Zed ACP. Zed's `antigravity-acp` registry integration and `agy-fast` both work with **Node.js >= 20** alone—no `agy` CLI is needed. Use `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs <command>` instead of `agy plugin ...`.
- **Recovery/rollback:** N/A (no changes required).
- **What not to do:** Do **not** install the standalone `agy` CLI solely to make Zed ACP work, and do **not** assume missing `agy` means `agy-fast` is broken.

---

## 2. Confusion between Antigravity Desktop/IDE, ACP Registry integration, and Antigravity CLI

- **Symptom:** Plugins, rules, or MCP tools behave differently (or appear under different names) between Zed and Antigravity Desktop/IDE.
- **Likely cause:** These are separate host surfaces:
  - **Antigravity Desktop/IDE** loads `~/.gemini/config/plugins/agy-fast/` natively (`agy-fast_fast`).
  - **Zed ACP (`antigravity-acp`)** is managed by Zed's External Agents Registry and receives MCP servers forwarded from Zed's `context_servers` (`agy-fast`).
  - **Antigravity CLI (`agy`)** is a standalone terminal client.
- **How to diagnose:** Check your `~/.config/zed/settings.json` for `agent_servers.antigravity-acp` and `context_servers.agy-fast`, and check `~/.gemini/config/rules/` for `agy-fast-routing.md`.
- **Verified fix:** `[Verified]` Configure `agy-fast` in Zed's `context_servers` and install `~/.gemini/config/rules/agy-fast-routing.md` for Zed ACP sessions. Keep `plugins/agy-fast/rules/AGENTS.md` for native Desktop/IDE/CLI sessions.
- **Recovery/rollback:** Remove unwanted entries from `context_servers` or `~/.gemini/config/rules/` without uninstalling the underlying plugin.
- **What not to do:** Do **not** assume a native Desktop/IDE plugin configuration automatically works identically inside Zed ACP.

---

## 3. `agy-fast_fast` initialize failure

- **Symptom:** Antigravity displays:
  `The MCP server 'agy-fast_fast' failed to initialize: connection closed: calling "initialize": client is closing: ...`
- **Likely cause:** The native Antigravity plugin path (`mcpServers.fast` in `plugins/agy-fast/mcp_config.json`, exposed as `agy-fast_fast`) failed during host-side initialization or stream startup inside the ACP/host environment.
- **How to diagnose:** Verify whether the underlying MCP server binary itself works cleanly:
  ```bash
  printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"diag","version":"1.0"}}}\n' \
    | node ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs
  ```
  If this prints valid JSON-RPC (`{"jsonrpc":"2.0","id":1,"result":{...}}`), the server binary is healthy and the issue is in the native `agy-fast_fast` launch path.
- **Verified fix:** `[Verified]` Bypass the native `agy-fast_fast` path in Zed by configuring the standalone MCP server named **`agy-fast`** in `~/.config/zed/settings.json` under `context_servers` (using `node` + `~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs`, `timeout: 120`), and route via `~/.gemini/config/rules/agy-fast-routing.md`. *(Note: the underlying `agy-fast_fast` host initialization failure is a known issue and is not claimed fixed by SkillIssue.)*
- **Recovery/rollback:** Run `./install.sh --with-zed` (creates a `.bak` backup of `settings.json`) and start a new Zed ACP thread.
- **What not to do:** Do **not** rename `agy-fast_fast` to `agy-fast` inside `mcp_config.json` expecting it to change Zed forwarding, and do **not** repeatedly reinstall `agy-fast` expecting `agy-fast_fast` to self-heal if `mcp-server.mjs` already passes direct JSON-RPC checks.

---

## 4. `invalid character 'R' looking for beginning of value`

- **Symptom:** MCP initialization fails with:
  `invalid character 'R' looking for beginning of value`
- **Likely cause:** A Go JSON-RPC client (`encoding/json`) attempted to parse stdout from an MCP subprocess and encountered a non-JSON line beginning with `'R'` instead of `'{'` or `'['` (for example, banner/log text emitted by a wrapper or host launch layer before JSON-RPC framing).
- **How to diagnose:** Run the direct `initialize` test above with `stderr` separated:
  ```bash
  printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"diag","version":"1.0"}}}\n' \
    | node ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs 2>/tmp/agy-fast-stderr.log
  cat /tmp/agy-fast-stderr.log
  ```
  Confirm `stdout` starts with `{` and `stderr` is empty.
- **Verified fix:** `[Verified]` Use Zed's direct `context_servers.agy-fast` entry (`command: "node"`, `args: ["<HOME>/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs"]`) instead of `npx` wrappers or the failing `agy-fast_fast` plugin path. Direct `node` invocation avoids package-runner stdout noise and launches the verified JSON-RPC entrypoint directly.
- **Recovery/rollback:** Restore your previous `~/.config/zed/settings.json.bak.<timestamp>` if needed.
- **What not to do:** Do **not** put shell `echo` statements or `npx` progress banners in front of an MCP stdio server's `stdout`.

---

## 5. Zed MCP server stuck loading or showing red status

- **Symptom:** In Zed, `agy-fast` stays on a spinner or shows a red error indicator instead of green active status.
- **Likely cause:**
  1. `node` is not on Zed's GUI `$PATH` (common on macOS with Homebrew/nvm/fnm).
  2. The path in `args` uses a literal `~` that was not expanded, or points to a missing `dist/mcp-server.mjs`.
  3. Timeout is too short on a cold start.
- **How to diagnose:**
  ```bash
  which node
  ls -la ~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs
  node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor
  ```
- **Verified fix:**
  - `[Verified]` Run `./install.sh --with-zed` (or `node scripts/merge-zed-settings.mjs --force`) so `args` uses the full expanded `$HOME` path and `timeout: 120`.
  - `[Environment-dependent]` If Zed fails to spawn `"node"` (nvm/volta/asdf), replace `"command": "node"` in `~/.config/zed/settings.json` with the absolute path from `which node` (e.g., `/opt/homebrew/bin/node`).
- **Recovery/rollback:** Revert to the `.bak.<timestamp>` backup created by `merge-zed-settings.mjs`.
- **What not to do:** Do **not** replace `dist/mcp-server.mjs` with `scripts/install.mjs` without passing `mcp`, and do **not** point `args` at a relative path.

---

## 6. MCP server visible but tools not invoked

- **Symptom:** Zed shows `agy-fast` is green/active and its 5 tools appear in the tool list, yet Antigravity ignores them and runs serial native searches/commands.
- **Likely cause:** Tool **availability** is not the same as **routing**. Without a concise user rule telling the agent *when* to prefer `agy-fast` (and referencing the Zed server name `agy-fast` instead of `agy-fast_fast`), the model defaults to built-in tools.
- **How to diagnose:**
  1. Verify `~/.gemini/config/rules/agy-fast-routing.md` exists and references server name `agy-fast`.
  2. Start a **new** Antigravity ACP thread (existing threads may have cached earlier instructions).
  3. Run the verification prompt from [zed-antigravity-agy-fast-setup.md](zed-antigravity-agy-fast-setup.md#reproducible-verification-prompt).
- **Verified fix:** `[Verified]` Install `config/gemini/rules/agy-fast-routing.md` into `~/.gemini/config/rules/agy-fast-routing.md` (done automatically by `./install.sh`), then start a fresh ACP thread.
- **Recovery/rollback:** Remove or edit `~/.gemini/config/rules/agy-fast-routing.md`.
- **What not to do:** Do **not** duplicate the entire `plugins/agy-fast/rules/AGENTS.md` file across multiple global rule files (and remember `AGENTS.md` references `agy-fast_fast`, not `agy-fast`).

---

## 7. Agent does not automatically load a specialized skill

- **Symptom:** You ask a question about a framework (e.g., NestJS or Prisma), and the agent answers generically without reading `~/.gemini/config/skills/global-skills-catalog/library/<skill>/SKILL.md`.
- **Likely cause:** Specialized skills live inside `global-skills-catalog/library/` (to avoid exceeding customization budgets). If `global-skills-catalog` is missing, out of sync, or `rules/AGENTS.local.md` was overwritten/missing, the agent may not check `index.md`.
- **How to diagnose:**
  ```bash
  ls -la ~/.gemini/config/skills/
  head -n 10 ~/.gemini/config/skills/global-skills-catalog/index.md
  cat ~/.gemini/config/plugins/agy-fast/rules/AGENTS.local.md
  ```
- **Verified fix:** `[Verified]` Re-run `node ~/.gemini/config/sync-global-skills.mjs` to ensure `global-skills-catalog/index.md` and `library/` symlinks are current, and explicitly mention the skill in natural language when needed (e.g., *"Use the NestJS skill from my global skills catalog"*).
- **Recovery/rollback:** Run `./install.sh` to restore missing `global-skills-catalog` files without deleting custom skills.
- **What not to do:** Do **not** symlink all 356 skills directly into `~/.gemini/config/skills/`—that defeats progressive discovery and exceeds direct skill budgets.

---

## 8. `/global-skills-catalog` not recognized as an ACP command

- **Symptom:** Entering `/global-skills-catalog` in Zed's Antigravity ACP chat returns an error stating it is not a recognized command.
- **Likely cause:** ACP slash commands are host/agent-registered commands, **not** Antigravity skill names.
- **How to diagnose:** Observe the ACP rejection message when typing `/global-skills-catalog` vs. sending a plain sentence.
- **Verified fix:** `[Verified]` Ask in natural language instead, e.g.:
  `"Check my global-skills-catalog index and use the <technology> skill."`
- **Recovery/rollback:** None needed.
- **What not to do:** Do **not** try to register 350+ slash commands in ACP or treat skill directories as ACP slash commands.

---

## 9. Skills duplicated between `~/.agents/skills` and `~/.gemini/config/skills`

- **Symptom:** Disk usage is doubled because all 356 skill directories exist as full physical copies in both `~/.agents/skills/` and `~/.gemini/config/skills/`.
- **Likely cause:** An older version of `sync-global-skills.mjs` copied every skill directory instead of creating symlinks.
- **How to diagnose:**
  ```bash
  ls -l ~/.gemini/config/skills/ | head -n 15
  ls -l ~/.gemini/config/skills/global-skills-catalog/library/ | head -n 10
  ```
  If entries begin with `d` instead of `l` (symlink), they are physical copies.
- **Verified fix:** `[Verified]` Run the updated synchronizer in symlink mode:
  ```bash
  node ~/.gemini/config/sync-global-skills.mjs --mode symlink
  ```
  *(Or run `./install.sh --link-skills` if you also want `~/.agents/skills/` to symlink directly into your SkillIssue git clone.)*
- **Recovery/rollback:** To switch back to physical copies at `~/.gemini/config/skills/`, run `node ~/.gemini/config/sync-global-skills.mjs --mode copy`.
- **What not to do:** Do **not** `rm -rf ~/.gemini/config/skills` blindly if you have custom skills inside it—the updated `sync-global-skills.mjs` preserves unmanaged custom directories while migrating managed ones.

---

## 10. Sync script converting symlinks into copies

- **Symptom:** After running `sync-global-skills.mjs` or `universal-updater.sh`, symlinks in `~/.gemini/config/skills/` or `library/` were replaced with copied directories—or symlinked skills in `~/.agents/skills/` were skipped entirely.
- **Likely cause:** Legacy `sync-global-skills.mjs` used `ensureRealDir()` / `copyDirClean()` (which deleted symlinks) and `dirent.isDirectory()` (which returns `false` for symlinks in Node.js `readdirSync`).
- **How to diagnose:** Inspect `~/.gemini/config/sync-global-skills.mjs` or run `node ~/.gemini/config/sync-global-skills.mjs --dry-run`.
- **Verified fix:** `[Verified]` Update `~/.gemini/config/sync-global-skills.mjs` by pulling SkillIssue and running `./install.sh` (or copying `config/gemini/sync-global-skills.mjs`). The fixed synchronizer follows symlinks in `~/.agents/skills/`, preserves valid symlinks in `~/.gemini/config/skills/`, and persists `.sync-manifest.json`.
- **Recovery/rollback:** Re-run `node ~/.gemini/config/sync-global-skills.mjs --mode symlink` to restore symlinks.
- **What not to do:** Do **not** run an outdated copy of `sync-global-skills.mjs` from outside SkillIssue.

---

## 11. Zed settings being overwritten by installers

- **Symptom:** Running an installer replaced `~/.config/zed/settings.json`, wiping themes, fonts, model choices, or other MCP/ACP servers.
- **Likely cause:** Earlier `install.sh --with-zed` ran `cp config/zed/settings.json ~/.config/zed/settings.json` directly.
- **How to diagnose:** Check `~/.config/zed/` for `settings.json.bak.<timestamp>` backup files.
- **Verified fix:** `[Verified]` Current `./install.sh --with-zed` delegates to `scripts/merge-zed-settings.mjs`, which parses JSONC, backs up your file, and merges only missing `context_servers.agy-fast` and `agent_servers.antigravity-acp` keys while preserving everything else.
- **Recovery/rollback:** Restore your previous file from `~/.config/zed/settings.json.bak.<timestamp>`, then re-run `./install.sh --with-zed`.
- **What not to do:** Do **not** manually `cp config/zed/settings.json ~/.config/zed/settings.json` over an existing Zed configuration.

---

## 12. Missing `ripgrep` (`rg`) with Node.js fallback

- **Symptom:** `doctor` reports `ripgrep (rg): not found (using Node.js fallback)` (or similar).
- **Likely cause:** `ripgrep` is not installed on `$PATH`.
- **How to diagnose:**
  ```bash
  command -v rg || echo "rg not installed"
  node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs doctor
  ```
- **Verified fix:** `[Verified]` `batch_search` works automatically via its built-in pure-Node.js search fallback—no action is required for correctness. `[Environment-dependent]` For faster searches on very large monorepos, optionally install `ripgrep` (e.g., `brew install ripgrep` on macOS or `apt install ripgrep` on Ubuntu/Debian).
- **Recovery/rollback:** N/A.
- **What not to do:** Do **not** block setup or treat absent `rg` as a fatal error.

---

## 13. Node.js version and `npm` / `npx` installation issues

- **Symptom:** `agy-fast` fails with syntax errors, `Node.js >= 20 is required`, or `npx -y agy-fast install` fails behind a proxy/offline network or stale npx cache.
- **Likely cause:** System Node.js is older than v20, or `npx` has a corrupted/offline cache.
- **How to diagnose:**
  ```bash
  node -v
  npm -v
  ```
- **Verified fix:**
  - `[Environment-dependent]` Upgrade to **Node.js >= 20 LTS** (e.g. via `brew install node`, `nvm`, or nodejs.org).
  - `[Verified]` If `npx` fails offline or due to npm registry issues, install directly from the bundled plugin inside SkillIssue using `./install.sh` (which requires no network access for `agy-fast`).
  - `[Environment-dependent]` If `~/.npm/_npx` is corrupted, clearing only `~/.npm/_npx` forces a clean `npx` download on the next run.
- **Recovery/rollback:** Re-run `./install.sh` from your local SkillIssue clone.
- **What not to do:** Do **not** run `npm install -g agy-fast` unnecessarily, and do **not** delete your runtime plugin directory `~/.gemini/config/plugins/agy-fast/` while offline.

---

## 14. Plugin update and rollback failures

- **Symptom:** `agy-fast` update fails, leaves an unexpected version, or overwrites `rules/AGENTS.local.md`.
- **Likely cause:** Network/GitHub release verification failure, a locked plugin file while an IDE/agent process is open, or running an unguarded `rm -rf` / `cp -R` over the plugin directory.
- **How to diagnose:**
  ```bash
  node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs status
  cat ~/.gemini/cache/agy-fast/config.json
  ```
- **Verified fix:**
  - `[Verified]` Use `node ~/.gemini/config/plugins/agy-fast/scripts/install.mjs update` (which runs an MCP smoke test before swapping and preserves `rules/*.local.md`), or run SkillIssue's `./install.sh` (which now preserves newer installed versions and snapshots `rules/*.local.md` before updating).
  - `[Environment-dependent]` If files are locked by a running editor/agent, close Zed / Antigravity Desktop and re-run the update.
- **Recovery/rollback:** Reinstall the bundled tested v0.3.4 plugin from SkillIssue with `./install.sh --force` (preserving your `rules/*.local.md` and `cache/agy-fast/config.json`).
- **What not to do:** Do **not** `rm -rf ~/.gemini/config/plugins/agy-fast` manually if you have customized `rules/AGENTS.local.md` or other `rules/*.local.md` files.

---

## 15. Broken symlinks after moving the source repository

- **Symptom:** After moving or renaming your `SkillIssue` clone directory, `~/.agents/skills/<name>` (and/or `~/.gemini/config/skills/<name>`) shows broken symlinks and skills disappear from discovery.
- **Likely cause:** When installed with `./install.sh --link-skills`, `~/.agents/skills/<name>` points to the canonical path of `<repo>/skills/<name>` at install time. Moving the repo invalidates that path.
- **How to diagnose:**
  ```bash
  find ~/.agents/skills ~/.gemini/config/skills -maxdepth 3 -type l ! -exec test -e {} \; -print
  ```
- **Verified fix:** `[Verified]` Change into the new SkillIssue directory and re-run:
  ```bash
  cd /path/to/new/SkillIssue
  ./install.sh --link-skills
  ```
  Both `install.sh` and `sync-global-skills.mjs` detect broken managed symlinks and relink them safely.
- **Recovery/rollback:** To decouple from the repo clone permanently, run `./install.sh --copy-skills`.
- **What not to do:** Do **not** manually delete `~/.agents/skills` without checking for custom non-SkillIssue skills first; use `./install.sh --link-skills` or `--copy-skills` to repair only SkillIssue-managed links.
