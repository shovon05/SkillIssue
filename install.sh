#!/usr/bin/env bash
set -euo pipefail

# Cross-platform (macOS & Linux) importer for SkillIssue.
# Lets anyone easily import all 356+ skills, guides, agy-fast plugin,
# sync/updater scripts, and optional Zed/LaunchAgent configs onto their machine.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENTS_DIR="${HOME}/.agents"
AGENTS_SKILLS_DIR="${AGENTS_DIR}/skills"
CLAUDE_SKILLS_DIR="${HOME}/.claude/skills"
GEMINI_CONFIG_DIR="${HOME}/.gemini/config"
GEMINI_PLUGINS_DIR="${GEMINI_CONFIG_DIR}/plugins"
GEMINI_CACHE_DIR="${HOME}/.gemini/cache/agy-fast"
GEMINI_ACP_DIR="${HOME}/.gemini/antigravity-acp"
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
ZED_CONFIG_DIR="${HOME}/.config/zed"

INSTALL_GEMINI=true
INSTALL_CLAUDE=false
WITH_LAUNCHD=false
WITH_ZED=false

for arg in "$@"; do
  case "$arg" in
    --skills-only)
      INSTALL_GEMINI=false
      ;;
    --gemini)
      INSTALL_GEMINI=true
      ;;
    --claude)
      INSTALL_CLAUDE=true
      ;;
    --with-launchd)
      WITH_LAUNCHD=true
      ;;
    --with-zed)
      WITH_ZED=true
      ;;
    --all)
      INSTALL_GEMINI=true
      WITH_ZED=true
      if [[ "$(uname -s)" == "Darwin" ]]; then
        WITH_LAUNCHD=true
      fi
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./install.sh [options]

Imports skills, plugins, and agent configs from SkillIssue into your machine.

Options:
  (default)        Install 356 skills -> ~/.agents/skills/, plus agy-fast plugin &
                   Gemini skill catalog sync -> ~/.gemini/config/
  --skills-only    Only install the 356 skills into ~/.agents/skills/ (skip ~/.gemini)
  --claude         Also copy the 6 core skills into ~/.claude/skills/ for Claude Code
  --with-zed       Copy config/zed/settings.json -> ~/.config/zed/settings.json (with backup)
  --with-launchd   (macOS) Install & load the 20h universal-updater LaunchAgent
  --all            Install everything (Gemini/Antigravity + Zed + macOS LaunchAgent)
  -h, --help       Show this help message
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Run ./install.sh --help for usage." >&2
      exit 1
      ;;
  esac
done

replace_tilde_in_file() {
  local file="$1"
  local tmp="${file}.tmp.$$"
  sed "s|~/.gemini/|${HOME}/.gemini/|g" "${file}" > "${tmp}"
  mv "${tmp}" "${file}"
}

echo "==> Installing 356 skills into ${AGENTS_SKILLS_DIR}..."
mkdir -p "${AGENTS_SKILLS_DIR}"
count=0
for dir in "${REPO_ROOT}/skills/"*/; do
  name="$(basename "${dir}")"
  if [[ "${name}" == "system" || "${name}" == "global-skills-catalog" ]]; then
    continue
  fi
  rm -rf "${AGENTS_SKILLS_DIR}/${name}"
  cp -R "${dir%/}" "${AGENTS_SKILLS_DIR}/${name}"
  count=$((count + 1))
done

if [[ ! -f "${AGENTS_DIR}/.skill-lock.json" ]]; then
  cp "${REPO_ROOT}/config/agents/.skill-lock.json" "${AGENTS_DIR}/.skill-lock.json"
fi
echo "    Installed ${count} skills to ${AGENTS_SKILLS_DIR}."

if [[ "${INSTALL_CLAUDE}" == "true" ]]; then
  echo "==> Installing core skills into ${CLAUDE_SKILLS_DIR}..."
  mkdir -p "${CLAUDE_SKILLS_DIR}"
  for core in \
    frontend-design \
    webapp-testing \
    vercel-composition-patterns \
    vercel-react-best-practices \
    web-design-guidelines \
    supabase-postgres-best-practices; do
    if [[ -d "${REPO_ROOT}/skills/${core}" ]]; then
      rm -rf "${CLAUDE_SKILLS_DIR}/${core}"
      cp -R "${REPO_ROOT}/skills/${core}" "${CLAUDE_SKILLS_DIR}/${core}"
    fi
  done
fi

if [[ "${INSTALL_GEMINI}" == "true" ]]; then
  echo "==> Installing agy-fast plugin & Gemini scripts into ${GEMINI_CONFIG_DIR}..."
  mkdir -p "${GEMINI_PLUGINS_DIR}" "${GEMINI_CACHE_DIR}" "${GEMINI_ACP_DIR}"
  rm -rf "${GEMINI_PLUGINS_DIR}/agy-fast"
  cp -R "${REPO_ROOT}/plugins/agy-fast" "${GEMINI_PLUGINS_DIR}/agy-fast"
  replace_tilde_in_file "${GEMINI_PLUGINS_DIR}/agy-fast/rules/AGENTS.local.md"

  cp "${REPO_ROOT}/config/gemini/sync-global-skills.mjs" "${GEMINI_CONFIG_DIR}/sync-global-skills.mjs"
  cp "${REPO_ROOT}/config/gemini/universal-updater.sh" "${GEMINI_CONFIG_DIR}/universal-updater.sh"
  chmod +x "${GEMINI_CONFIG_DIR}/sync-global-skills.mjs" "${GEMINI_CONFIG_DIR}/universal-updater.sh"

  if [[ ! -f "${GEMINI_CACHE_DIR}/config.json" ]]; then
    cp "${REPO_ROOT}/config/gemini/agy-fast-cache-config.json" "${GEMINI_CACHE_DIR}/config.json"
  fi
  if [[ ! -f "${GEMINI_ACP_DIR}/settings.json" ]]; then
    cp "${REPO_ROOT}/config/gemini/antigravity-acp-settings.json" "${GEMINI_ACP_DIR}/settings.json"
  fi

  if command -v node >/dev/null 2>&1; then
    echo "==> Syncing global skills catalog via sync-global-skills.mjs..."
    node "${GEMINI_CONFIG_DIR}/sync-global-skills.mjs"
  else
    echo "Warning: Node.js not found; install Node.js >= 20 and run:" >&2
    echo "  node \"${GEMINI_CONFIG_DIR}/sync-global-skills.mjs\"" >&2
  fi
fi

if [[ "${WITH_LAUNCHD}" == "true" ]]; then
  if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "Warning: --with-launchd is macOS-only; skipping." >&2
  else
    echo "==> Installing macOS LaunchAgent..."
    mkdir -p "${LAUNCH_AGENTS_DIR}"
    PLIST_DST="${LAUNCH_AGENTS_DIR}/com.antigravity.universal-updater.plist"
    sed "s|__HOME__|${HOME}|g" \
      "${REPO_ROOT}/config/launchd/com.antigravity.universal-updater.plist" > "${PLIST_DST}"
    launchctl unload "${PLIST_DST}" 2>/dev/null || true
    launchctl load "${PLIST_DST}" 2>/dev/null || true
  fi
fi

if [[ "${WITH_ZED}" == "true" ]]; then
  echo "==> Installing Zed settings into ${ZED_CONFIG_DIR}/settings.json..."
  mkdir -p "${ZED_CONFIG_DIR}"
  if [[ -f "${ZED_CONFIG_DIR}/settings.json" ]]; then
    backup="${ZED_CONFIG_DIR}/settings.json.bak.$(date +%s)"
    cp "${ZED_CONFIG_DIR}/settings.json" "${backup}"
    echo "    Backed up existing Zed settings to ${backup}"
  fi
  cp "${REPO_ROOT}/config/zed/settings.json" "${ZED_CONFIG_DIR}/settings.json"
fi

echo ""
echo "Done! Your skills and agent tools are ready."
