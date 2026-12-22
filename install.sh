#!/usr/bin/env bash
set -Eeuo pipefail

# Cross-platform (macOS & Linux) importer for SkillIssue.
# Supports both portable copy mode (default) and deduplicated symlink mode (--link-skills),
# preserves custom user skills, local plugin rules, and existing Zed settings,
# and rolls back partial skill changes on failure.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH:-}"
AGENTS_DIR="${HOME}/.agents"
AGENTS_SKILLS_DIR="${AGENTS_DIR}/skills"
AGENTS_MANIFEST="${AGENTS_DIR}/.skillissue-manifest"
AGENTS_LINKED_FILE="${AGENTS_DIR}/.skillissue-agents"
CLAUDE_SKILLS_DIR="${HOME}/.claude/skills"
GEMINI_CONFIG_DIR="${HOME}/.gemini/config"
GEMINI_RULES_DIR="${GEMINI_CONFIG_DIR}/rules"
GEMINI_PLUGINS_DIR="${GEMINI_CONFIG_DIR}/plugins"
GEMINI_CACHE_DIR="${HOME}/.gemini/cache/agy-fast"
GEMINI_ACP_DIR="${HOME}/.gemini/antigravity-acp"
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
ZED_CONFIG_DIR="${HOME}/.config/zed"

INSTALL_GEMINI=true
INSTALL_CLAUDE=false
LINK_AGENTS=false
WITH_LAUNCHD=false
WITH_ZED=false
WITH_RG=false
SKILL_MODE="copy"
SYNC_MODE=""
FORCE=false
DRY_RUN=false

usage() {
  cat <<'EOF'
Usage: ./install.sh [options]

Imports skills, plugins, routing rules, and agent configs from SkillIssue.

Options:
  (default)              Copy skills -> ~/.agents/skills/, install agy-fast plugin,
                         install global routing rule, and sync ~/.gemini/config/skills/
  --copy-skills          Copy skills into ~/.agents/skills/ (default; portable)
  --link-skills          Symlink skills in ~/.agents/skills/ -> repo clone (single copy)
  --sync-mode <mode>     Sync strategy for ~/.gemini/config/skills/: symlink | copy
  --skills-only          Only install skills into ~/.agents/skills/ (skip ~/.gemini)
  --gemini               Enable ~/.gemini/config setup (default)
  --claude               Also install the 6 core skills into ~/.claude/skills/
  --link-agents          Link ~/.agents/skills/* into every detected agent's
                         own skills directory (Claude Code, Cursor, OpenCode,
                         Amp, Windsurf, Continue; hosts that read
                         ~/.agents/skills directly need nothing)
  --with-zed             Safely merge agy-fast & antigravity-acp into Zed settings.json
  --with-rg              Ensure ripgrep (rg) is installed for fast agy-fast/IDE search
  --with-launchd         (macOS) Install & load the 20h universal-updater LaunchAgent
  --all                  Install everything: skills, Gemini/Antigravity, core
                         Claude skills, agent links, Zed, ripgrep, macOS LaunchAgent
  --force                Replace conflicting unmanaged files/directories (with backup)
  --dry-run              Preview planned actions without modifying files
  -h, --help             Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skills-only)
      INSTALL_GEMINI=false
      shift
      ;;
    --gemini)
      INSTALL_GEMINI=true
      shift
      ;;
    --claude)
      INSTALL_CLAUDE=true
      shift
      ;;
    --link-skills|--symlink-skills)
      SKILL_MODE="symlink"
      shift
      ;;
    --copy-skills)
      SKILL_MODE="copy"
      shift
      ;;
    --sync-mode)
      if [[ $# -lt 2 || ( "$2" != "symlink" && "$2" != "copy" ) ]]; then
        echo "Error: --sync-mode requires 'symlink' or 'copy'." >&2
        exit 1
      fi
      SYNC_MODE="$2"
      shift 2
      ;;
    --sync-mode=*)
      SYNC_MODE="${1#--sync-mode=}"
      if [[ "${SYNC_MODE}" != "symlink" && "${SYNC_MODE}" != "copy" ]]; then
        echo "Error: --sync-mode requires 'symlink' or 'copy'." >&2
        exit 1
      fi
      shift
      ;;
    --with-launchd)
      WITH_LAUNCHD=true
      shift
      ;;
    --with-zed)
      WITH_ZED=true
      shift
      ;;
    --with-rg)
      WITH_RG=true
      shift
      ;;
    --link-agents)
      LINK_AGENTS=true
      shift
      ;;
    --all)
      INSTALL_GEMINI=true
      INSTALL_CLAUDE=true
      LINK_AGENTS=true
      WITH_ZED=true
      WITH_RG=true
      if [[ "$(uname -s)" == "Darwin" ]]; then
        WITH_LAUNCHD=true
      fi
      shift
      ;;
    --force)
      FORCE=true
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      echo "Run ./install.sh --help for usage." >&2
      exit 1
      ;;
  esac
done

# Validate source repository
if [[ ! -d "${REPO_ROOT}/skills" ]]; then
  echo "Error: Source skills directory not found at ${REPO_ROOT}/skills" >&2
  exit 1
fi

# Rollback tracking
ROLLBACK_DIR=""
CREATED_PATHS=()
BACKUP_SRCS=()
BACKUP_DSTS=()
ROLLED_BACK=false
LAST_SKILL_RESULT=""

init_rollback() {
  if [[ "${DRY_RUN}" == "false" && -z "${ROLLBACK_DIR}" ]]; then
    ROLLBACK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/skillissue-rollback.XXXXXX")"
  fi
}

cleanup_rollback() {
  if [[ -n "${ROLLBACK_DIR}" && -d "${ROLLBACK_DIR}" && "${ROLLED_BACK}" == "false" ]]; then
    rm -rf "${ROLLBACK_DIR}"
  fi
}

perform_rollback() {
  local exit_code=$?
  if [[ "${ROLLED_BACK}" == "true" || "${DRY_RUN}" == "true" ]]; then
    return "${exit_code}"
  fi
  ROLLED_BACK=true
  echo "" >&2
  echo "Error encountered; rolling back changes..." >&2

  local i
  for (( i=${#CREATED_PATHS[@]}-1; i>=0; i-- )); do
    local p="${CREATED_PATHS[$i]}"
    if [[ -e "${p}" || -L "${p}" ]]; then
      rm -rf "${p}" 2>/dev/null || true
    fi
  done

  for (( i=${#BACKUP_SRCS[@]}-1; i>=0; i-- )); do
    local b_src="${BACKUP_SRCS[$i]}"
    local b_dst="${BACKUP_DSTS[$i]}"
    if [[ -e "${b_src}" || -L "${b_src}" ]]; then
      rm -rf "${b_dst}" 2>/dev/null || true
      mv "${b_src}" "${b_dst}" 2>/dev/null || true
    fi
  done

  cleanup_rollback
  echo "Rollback complete." >&2
  return "${exit_code}"
}

trap perform_rollback ERR INT TERM
trap cleanup_rollback EXIT

backup_existing_path() {
  local target="$1"
  init_rollback
  local idx="${#BACKUP_SRCS[@]}"
  local backup_path="${ROLLBACK_DIR}/item_${idx}"
  mv "${target}" "${backup_path}"
  BACKUP_SRCS+=("${backup_path}")
  BACKUP_DSTS+=("${target}")
}

record_created_path() {
  CREATED_PATHS+=("$1")
}

resolve_canonical_dir() {
  (cd "$1" 2>/dev/null && pwd -P)
}

readlink_abs() {
  local link_path="$1"
  local raw
  raw="$(readlink "${link_path}" 2>/dev/null || true)"
  if [[ -z "${raw}" ]]; then
    return 1
  fi
  if [[ "${raw}" == /* ]]; then
    printf '%s\n' "${raw}"
  else
    printf '%s/%s\n' "$(dirname "${link_path}")" "${raw}"
  fi
}

is_known_managed_skill() {
  local skill_name="$1"
  if [[ -f "${AGENTS_MANIFEST}" ]] && grep -Fxq "${skill_name}" "${AGENTS_MANIFEST}" 2>/dev/null; then
    return 0
  fi
  if [[ -f "${AGENTS_DIR}/.skill-lock.json" ]] && grep -Fq "\"${skill_name}\":" "${AGENTS_DIR}/.skill-lock.json" 2>/dev/null; then
    return 0
  fi
  if [[ -f "${REPO_ROOT}/config/agents/.skill-lock.json" ]] && grep -Fq "\"${skill_name}\":" "${REPO_ROOT}/config/agents/.skill-lock.json" 2>/dev/null; then
    return 0
  fi
  return 1
}

replace_tilde_in_file() {
  local file="$1"
  local tmp="${file}.tmp.$$"
  sed "s|~/.gemini/|${HOME}/.gemini/|g" "${file}" > "${tmp}"
  mv "${tmp}" "${file}"
}

# Validate target path safety
if [[ "${AGENTS_SKILLS_DIR}" == "${REPO_ROOT}" || "${REPO_ROOT}" == "${AGENTS_SKILLS_DIR}"/* ]]; then
  echo "Error: Target ${AGENTS_SKILLS_DIR} cannot be an ancestor of ${REPO_ROOT}." >&2
  exit 1
fi

install_skill_entry() {
  local src_dir="$1"
  local dst_dir="$2"
  local skill_name="$3"
  local mode="$4"
  LAST_SKILL_RESULT="skipped"

  if [[ ! -f "${src_dir}/SKILL.md" ]]; then
    echo "    Warning: Skipping ${skill_name} (missing SKILL.md)" >&2
    return 0
  fi

  local src_real
  src_real="$(resolve_canonical_dir "${src_dir}")"

  if [[ -L "${dst_dir}" ]]; then
    local link_target link_real=""
    link_target="$(readlink_abs "${dst_dir}" || true)"
    if [[ -d "${dst_dir}" ]]; then
      link_real="$(resolve_canonical_dir "${dst_dir}" || true)"
    fi

    if [[ "${mode}" == "symlink" ]]; then
      if [[ -n "${link_real}" && "${link_real}" == "${src_real}" && "${link_target}" == "${src_real}" ]]; then
        LAST_SKILL_RESULT="unchanged"
        return 0
      fi
      if [[ ! -e "${dst_dir}" ]]; then
        if [[ "${DRY_RUN}" == "true" ]]; then
          echo "    [dry-run] Replace broken symlink ${dst_dir} -> ${src_real}"
          LAST_SKILL_RESULT="changed"
          return 0
        fi
        backup_existing_path "${dst_dir}"
        ln -s "${src_real}" "${dst_dir}"
        LAST_SKILL_RESULT="changed"
        return 0
      fi
      if [[ "${link_target}" == "${REPO_ROOT}/skills/"* || "${FORCE}" == "true" ]] || is_known_managed_skill "${skill_name}"; then
        if [[ "${DRY_RUN}" == "true" ]]; then
          echo "    [dry-run] Relink ${dst_dir} -> ${src_real}"
          LAST_SKILL_RESULT="changed"
          return 0
        fi
        backup_existing_path "${dst_dir}"
        ln -s "${src_real}" "${dst_dir}"
        LAST_SKILL_RESULT="changed"
        return 0
      fi
      echo "    Warning: Preserved unmanaged symlink ${dst_dir} -> ${link_target} (use --force to replace)" >&2
      LAST_SKILL_RESULT="skipped"
      return 0
    else
      if [[ ! -e "${dst_dir}" || "${link_target}" == "${REPO_ROOT}/skills/"* || "${FORCE}" == "true" ]] || is_known_managed_skill "${skill_name}"; then
        if [[ "${DRY_RUN}" == "true" ]]; then
          echo "    [dry-run] Replace symlink with copy: ${dst_dir}"
          LAST_SKILL_RESULT="changed"
          return 0
        fi
        backup_existing_path "${dst_dir}"
        cp -R "${src_real}" "${dst_dir}"
        LAST_SKILL_RESULT="changed"
        return 0
      fi
      echo "    Warning: Preserved unmanaged symlink ${dst_dir} -> ${link_target} (use --force to replace)" >&2
      LAST_SKILL_RESULT="skipped"
      return 0
    fi
  elif [[ -e "${dst_dir}" ]]; then
    if [[ ! -d "${dst_dir}" ]]; then
      if [[ "${FORCE}" != "true" ]]; then
        echo "    Warning: Preserved non-directory ${dst_dir} (use --force to replace)" >&2
        LAST_SKILL_RESULT="skipped"
        return 0
      fi
      if [[ "${DRY_RUN}" == "true" ]]; then
        echo "    [dry-run] Replace ${dst_dir}"
        LAST_SKILL_RESULT="changed"
        return 0
      fi
      backup_existing_path "${dst_dir}"
      if [[ "${mode}" == "symlink" ]]; then
        ln -s "${src_real}" "${dst_dir}"
      else
        cp -R "${src_real}" "${dst_dir}"
      fi
      LAST_SKILL_RESULT="changed"
      return 0
    fi

    local same_content=false
    if diff -rq "${src_real}" "${dst_dir}" >/dev/null 2>&1; then
      same_content=true
    fi

    if [[ "${mode}" == "copy" && "${same_content}" == "true" ]]; then
      LAST_SKILL_RESULT="unchanged"
      return 0
    fi

    if [[ "${same_content}" == "true" || "${FORCE}" == "true" ]] || is_known_managed_skill "${skill_name}"; then
      if [[ "${DRY_RUN}" == "true" ]]; then
        echo "    [dry-run] ${mode}: migrate/update ${dst_dir}"
        LAST_SKILL_RESULT="changed"
        return 0
      fi
      backup_existing_path "${dst_dir}"
      if [[ "${mode}" == "symlink" ]]; then
        ln -s "${src_real}" "${dst_dir}"
      else
        cp -R "${src_real}" "${dst_dir}"
      fi
      LAST_SKILL_RESULT="changed"
      return 0
    fi

    echo "    Warning: Preserved existing custom directory ${dst_dir} (use --force to replace)" >&2
    LAST_SKILL_RESULT="skipped"
    return 0
  else
    if [[ "${DRY_RUN}" == "true" ]]; then
      echo "    [dry-run] ${mode}: ${dst_dir}"
      LAST_SKILL_RESULT="changed"
      return 0
    fi
    record_created_path "${dst_dir}"
    if [[ "${mode}" == "symlink" ]]; then
      ln -s "${src_real}" "${dst_dir}"
    else
      cp -R "${src_real}" "${dst_dir}"
    fi
    LAST_SKILL_RESULT="changed"
    return 0
  fi
}

echo "==> Installing skills into ${AGENTS_SKILLS_DIR} (mode: ${SKILL_MODE})..."
if [[ "${DRY_RUN}" == "false" ]]; then
  mkdir -p "${AGENTS_SKILLS_DIR}"
fi

changed_count=0
unchanged_count=0
skipped_count=0
installed_names=()

for dir in "${REPO_ROOT}/skills/"*/; do
  name="$(basename "${dir}")"
  if [[ "${name}" == "system" || "${name}" == "global-skills-catalog" ]]; then
    continue
  fi
  install_skill_entry "${dir%/}" "${AGENTS_SKILLS_DIR}/${name}" "${name}" "${SKILL_MODE}"
  case "${LAST_SKILL_RESULT}" in
    changed)
      changed_count=$((changed_count + 1))
      installed_names+=("${name}")
      ;;
    unchanged)
      unchanged_count=$((unchanged_count + 1))
      installed_names+=("${name}")
      ;;
    *)
      skipped_count=$((skipped_count + 1))
      ;;
  esac
done

if [[ "${DRY_RUN}" == "false" ]]; then
  if [[ ! -f "${AGENTS_DIR}/.skill-lock.json" ]]; then
    cp "${REPO_ROOT}/config/agents/.skill-lock.json" "${AGENTS_DIR}/.skill-lock.json"
    record_created_path "${AGENTS_DIR}/.skill-lock.json"
  fi
  printf '%s\n' "${installed_names[@]}" > "${AGENTS_MANIFEST}"
  # Remember where this clone lives so universal-updater.sh can
  # `git pull --ff-only` it later; that pull is how upstream skill
  # updates committed to this repo reach this machine.
  printf '%s\n' "${REPO_ROOT}" > "${AGENTS_DIR}/.skillissue-repo"
fi

# The updater lives with the skills it maintains: ~/.agents/skills/ is the
# one canonical directory, so universal-updater.sh is installed there too
# (symlink to this clone's template in symlink mode, a copy otherwise).
# The Gemini catalog sync skips it: it is a file, not a skill directory.
CANONICAL_UPDATER="${AGENTS_SKILLS_DIR}/universal-updater.sh"
if [[ "${DRY_RUN}" == "true" ]]; then
  echo "==> [dry-run] Install updater -> ${CANONICAL_UPDATER} (${SKILL_MODE})"
else
  if [[ -e "${CANONICAL_UPDATER}" || -L "${CANONICAL_UPDATER}" ]]; then
    backup_existing_path "${CANONICAL_UPDATER}"
  else
    record_created_path "${CANONICAL_UPDATER}"
  fi
  if [[ "${SKILL_MODE}" == "symlink" ]]; then
    ln -s "${REPO_ROOT}/config/gemini/universal-updater.sh" "${CANONICAL_UPDATER}"
  else
    cp "${REPO_ROOT}/config/gemini/universal-updater.sh" "${CANONICAL_UPDATER}"
    chmod +x "${CANONICAL_UPDATER}"
  fi
fi

echo "    Skills summary (${SKILL_MODE}): updated/linked=${changed_count}, unchanged=${unchanged_count}, skipped=${skipped_count}."

if [[ "${INSTALL_CLAUDE}" == "true" ]]; then
  echo "==> Installing core skills into ${CLAUDE_SKILLS_DIR} (mode: ${SKILL_MODE})..."
  if [[ "${DRY_RUN}" == "false" ]]; then
    mkdir -p "${CLAUDE_SKILLS_DIR}"
  fi
  for core in \
    frontend-design \
    webapp-testing \
    vercel-composition-patterns \
    vercel-react-best-practices \
    web-design-guidelines \
    supabase-postgres-best-practices; do
    if [[ -d "${REPO_ROOT}/skills/${core}" ]]; then
      install_skill_entry "${REPO_ROOT}/skills/${core}" "${CLAUDE_SKILLS_DIR}/${core}" "${core}" "${SKILL_MODE}"
    fi
  done
fi

# Link the canonical ~/.agents/skills/* into an agent host that keeps its
# own global skills directory. Existing entries (custom skills, unmanaged
# links, real directories) are always preserved; only missing names are
# linked, so re-runs just add whatever is new. Linked target directories
# are recorded in ~/.agents/.skillissue-agents so universal-updater.sh
# can refresh the same links after every future pull.
link_canonical_into() {
  local agent_name="$1"
  local target_dir="$2"
  echo "==> Linking canonical skills into ${agent_name} (${target_dir})..."
  if [[ "${DRY_RUN}" == "true" ]]; then
    echo "    [dry-run] Link missing ~/.agents/skills/* entries into ${target_dir}"
    return 0
  fi
  mkdir -p "${target_dir}"
  local linked_count=0
  local existing_count=0
  local src_dir src_name dst_dir
  for src_dir in "${AGENTS_SKILLS_DIR}/"*/; do
    [[ -f "${src_dir}SKILL.md" ]] || continue
    src_name="$(basename "${src_dir}")"
    dst_dir="${target_dir}/${src_name}"
    if [[ -e "${dst_dir}" || -L "${dst_dir}" ]]; then
      existing_count=$((existing_count + 1))
      continue
    fi
    ln -s "${AGENTS_SKILLS_DIR}/${src_name}" "${dst_dir}"
    linked_count=$((linked_count + 1))
  done
  echo "    ${agent_name}: linked=${linked_count}, already-present=${existing_count} (preserved)."
  printf '%s\n' "${target_dir}" >> "${AGENTS_LINKED_TMP}"
}

if [[ "${LINK_AGENTS}" == "true" ]]; then
  CONFIG_HOME="${XDG_CONFIG_HOME:-${HOME}/.config}"
  AGENTS_LINKED_TMP="$(mktemp "${TMPDIR:-/tmp}/skillissue-agents.XXXXXX")"
  record_created_path "${AGENTS_LINKED_TMP}"
  [[ -d "${HOME}/.claude" ]] && link_canonical_into "Claude Code" "${HOME}/.claude/skills"
  [[ -d "${HOME}/.cursor" ]] && link_canonical_into "Cursor" "${HOME}/.cursor/skills"
  [[ -d "${CONFIG_HOME}/opencode" ]] && link_canonical_into "OpenCode" "${CONFIG_HOME}/opencode/skills"
  [[ -d "${CONFIG_HOME}/amp" ]] && link_canonical_into "Amp" "${CONFIG_HOME}/agents/skills"
  [[ -d "${HOME}/.codeium/windsurf" ]] && link_canonical_into "Windsurf" "${HOME}/.codeium/windsurf/skills"
  [[ -d "${HOME}/.continue" ]] && link_canonical_into "Continue" "${HOME}/.continue/skills"
  if [[ "${DRY_RUN}" == "false" ]]; then
    if [[ -s "${AGENTS_LINKED_TMP}" ]]; then
      sort -u "${AGENTS_LINKED_TMP}" > "${AGENTS_LINKED_FILE}"
      echo "    Recorded linked agent directories in ${AGENTS_LINKED_FILE}."
    else
      echo "    No known agent directories detected; nothing to link."
    fi
  fi
  rm -f "${AGENTS_LINKED_TMP}"
fi

read_plugin_version() {
  local pj="$1"
  if [[ ! -f "${pj}" ]]; then
    return 1
  fi
  sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${pj}" | head -n 1
}

if [[ "${INSTALL_GEMINI}" == "true" ]]; then
  echo "==> Configuring ~/.gemini/config (agy-fast plugin, global rules, sync scripts)..."
  if [[ "${DRY_RUN}" == "false" ]]; then
    mkdir -p "${GEMINI_PLUGINS_DIR}" "${GEMINI_RULES_DIR}" "${GEMINI_CACHE_DIR}" "${GEMINI_ACP_DIR}"
  fi

  PLUGIN_DST="${GEMINI_PLUGINS_DIR}/agy-fast"
  REPO_PLUGIN_VER="$(read_plugin_version "${REPO_ROOT}/plugins/agy-fast/plugin.json" || echo "0.0.0")"
  DST_PLUGIN_VER="$(read_plugin_version "${PLUGIN_DST}/plugin.json" || echo "")"

  install_plugin=true
  if [[ -L "${PLUGIN_DST}" && "${FORCE}" != "true" ]]; then
    echo "    Preserved symlinked agy-fast plugin at ${PLUGIN_DST}."
    install_plugin=false
  elif [[ -n "${DST_PLUGIN_VER}" && "${FORCE}" != "true" ]] && command -v node >/dev/null 2>&1; then
    is_newer_installed="$(node -e '
      const [a, b] = process.argv.slice(1).map((v) => v.split(".").map((n) => parseInt(n, 10) || 0));
      for (let i = 0; i < 3; i++) {
        if ((a[i] || 0) > (b[i] || 0)) { console.log("yes"); process.exit(0); }
        if ((a[i] || 0) < (b[i] || 0)) { console.log("no"); process.exit(0); }
      }
      console.log("equal");
    ' "${DST_PLUGIN_VER}" "${REPO_PLUGIN_VER}" 2>/dev/null || echo "no")"
    if [[ "${is_newer_installed}" == "yes" ]]; then
      echo "    Preserved newer installed agy-fast v${DST_PLUGIN_VER} (repo bundles v${REPO_PLUGIN_VER}; use --force to overwrite)."
      install_plugin=false
    fi
  fi

  if [[ "${install_plugin}" == "true" ]]; then
    if [[ "${DRY_RUN}" == "true" ]]; then
      echo "    [dry-run] Install agy-fast v${REPO_PLUGIN_VER} to ${PLUGIN_DST} (preserving rules/*.local.md)"
    else
      init_rollback
      LOCAL_RULES_STAGE="${ROLLBACK_DIR}/local_rules"
      mkdir -p "${LOCAL_RULES_STAGE}"
      preserved_rules=()
      if [[ -d "${PLUGIN_DST}/rules" ]]; then
        for rf in "${PLUGIN_DST}/rules/"*.local.md; do
          if [[ -f "${rf}" ]]; then
            cp -p "${rf}" "${LOCAL_RULES_STAGE}/$(basename "${rf}")"
            preserved_rules+=("$(basename "${rf}")")
          fi
        done
      fi

      if [[ -e "${PLUGIN_DST}" || -L "${PLUGIN_DST}" ]]; then
        backup_existing_path "${PLUGIN_DST}"
      else
        record_created_path "${PLUGIN_DST}"
      fi

      cp -R "${REPO_ROOT}/plugins/agy-fast" "${PLUGIN_DST}"

      if [[ ${#preserved_rules[@]} -gt 0 ]]; then
        mkdir -p "${PLUGIN_DST}/rules"
        for rname in "${preserved_rules[@]}"; do
          cp -p "${LOCAL_RULES_STAGE}/${rname}" "${PLUGIN_DST}/rules/${rname}"
        done
        echo "    Preserved local plugin rule(s): ${preserved_rules[*]}"
      elif [[ -f "${PLUGIN_DST}/rules/AGENTS.local.md" ]]; then
        replace_tilde_in_file "${PLUGIN_DST}/rules/AGENTS.local.md"
      fi
    fi
  else
    if [[ "${DRY_RUN}" == "false" && -d "${PLUGIN_DST}/rules" && ! -f "${PLUGIN_DST}/rules/AGENTS.local.md" && -f "${REPO_ROOT}/plugins/agy-fast/rules/AGENTS.local.md" ]]; then
      cp "${REPO_ROOT}/plugins/agy-fast/rules/AGENTS.local.md" "${PLUGIN_DST}/rules/AGENTS.local.md"
      replace_tilde_in_file "${PLUGIN_DST}/rules/AGENTS.local.md"
      echo "    Seeded missing rules/AGENTS.local.md."
    fi
  fi

  ROUTING_SRC="${REPO_ROOT}/config/gemini/rules/agy-fast-routing.md"
  ROUTING_DST="${GEMINI_RULES_DIR}/agy-fast-routing.md"
  if [[ -f "${ROUTING_SRC}" ]]; then
    if [[ -f "${ROUTING_DST}" && "${FORCE}" != "true" ]]; then
      echo "    Preserved existing global rule ${ROUTING_DST} (use --force to overwrite)."
    else
      if [[ "${DRY_RUN}" == "true" ]]; then
        echo "    [dry-run] Install global routing rule -> ${ROUTING_DST}"
      else
        if [[ -f "${ROUTING_DST}" ]]; then
          backup_existing_path "${ROUTING_DST}"
        else
          record_created_path "${ROUTING_DST}"
        fi
        cp "${ROUTING_SRC}" "${ROUTING_DST}"
        echo "    Installed global routing rule -> ${ROUTING_DST}"
      fi
    fi
  fi

  if [[ "${DRY_RUN}" == "false" ]]; then
    cp "${REPO_ROOT}/config/gemini/sync-global-skills.mjs" "${GEMINI_CONFIG_DIR}/sync-global-skills.mjs"
    # Legacy shim only: schedules installed before the updater moved into
    # ~/.agents/skills/ still point here and land on the canonical copy.
    printf '#!/bin/sh\n# Legacy shim — the canonical updater lives in ~/.agents/skills/\nexec "%s/.agents/skills/universal-updater.sh" "$@"\n' "${HOME}" > "${GEMINI_CONFIG_DIR}/universal-updater.sh"
    chmod +x "${GEMINI_CONFIG_DIR}/sync-global-skills.mjs" "${GEMINI_CONFIG_DIR}/universal-updater.sh"

    if [[ ! -f "${GEMINI_CACHE_DIR}/config.json" ]]; then
      cp "${REPO_ROOT}/config/gemini/agy-fast-cache-config.json" "${GEMINI_CACHE_DIR}/config.json"
    fi
    if [[ ! -f "${GEMINI_ACP_DIR}/settings.json" ]]; then
      cp "${REPO_ROOT}/config/gemini/antigravity-acp-settings.json" "${GEMINI_ACP_DIR}/settings.json"
    fi
  else
    echo "    [dry-run] Copy sync-global-skills.mjs -> ${GEMINI_CONFIG_DIR}/ (updater shim only; canonical updater is in ${AGENTS_SKILLS_DIR}/)"
  fi

  if command -v node >/dev/null 2>&1; then
    echo "==> Syncing global skills catalog via sync-global-skills.mjs..."
    sync_args=()
    if [[ -n "${SYNC_MODE}" ]]; then
      sync_args+=(--mode "${SYNC_MODE}")
    fi
    if [[ "${DRY_RUN}" == "true" ]]; then
      sync_args+=(--dry-run)
    fi
    if [[ "${FORCE}" == "true" ]]; then
      sync_args+=(--force)
    fi
    if [[ ${#sync_args[@]} -gt 0 ]]; then
      node "${REPO_ROOT}/config/gemini/sync-global-skills.mjs" "${sync_args[@]}"
    else
      node "${REPO_ROOT}/config/gemini/sync-global-skills.mjs"
    fi
  else
    echo "Warning: Node.js not found; install Node.js >= 20 and run:" >&2
    echo "  node \"${GEMINI_CONFIG_DIR}/sync-global-skills.mjs\"" >&2
  fi
fi

if [[ "${WITH_LAUNCHD}" == "true" ]]; then
  if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "Warning: --with-launchd is macOS-only; skipping." >&2
  elif [[ "${DRY_RUN}" == "true" ]]; then
    echo "    [dry-run] Install LaunchAgent to ${LAUNCH_AGENTS_DIR}/com.antigravity.universal-updater.plist"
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
  echo "==> Configuring Zed settings at ${ZED_CONFIG_DIR}/settings.json (non-destructive merge)..."
  if command -v node >/dev/null 2>&1; then
    zed_args=(--target "${ZED_CONFIG_DIR}/settings.json" --template "${REPO_ROOT}/config/zed/settings.json")
    if [[ "${FORCE}" == "true" ]]; then
      zed_args+=(--force)
    fi
    if [[ "${DRY_RUN}" == "true" ]]; then
      zed_args+=(--dry-run)
    fi
    node "${REPO_ROOT}/scripts/merge-zed-settings.mjs" "${zed_args[@]}"
  else
    echo "Warning: Node.js >= 20 is required for safe JSON merge into ${ZED_CONFIG_DIR}/settings.json." >&2
    echo "Leaving existing Zed settings untouched. Merge config/zed/context-servers-snippet.json manually." >&2
  fi
fi

if [[ "${WITH_RG}" == "true" ]]; then
  echo "==> Checking ripgrep (rg) for fast agy-fast and editor search..."
  if command -v rg >/dev/null 2>&1; then
    echo "    ripgrep (rg) already installed at $(command -v rg)."
  elif [[ "${DRY_RUN}" == "true" ]]; then
    echo "    [dry-run] Would install ripgrep (rg) if package manager is available."
  elif command -v brew >/dev/null 2>&1; then
    brew install ripgrep || echo "Warning: brew install ripgrep failed; agy-fast will use its Node.js fallback." >&2
  else
    echo "    Tip: install ripgrep for faster search (e.g. 'brew install ripgrep' or 'sudo apt install ripgrep')."
  fi
fi

echo ""
echo "Done! Your skills and agent tools are ready."
