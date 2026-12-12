#!/usr/bin/env sh
# Canonical location: ~/.agents/skills/universal-updater.sh
# This script lives in the universal skills directory it maintains and
# does all its work from there: pull the SkillIssue clone, propagate the
# update into ~/.agents/skills/, refresh agy-fast, re-sync Antigravity.
# (In the repo it is templated at config/gemini/universal-updater.sh;
# install.sh copies it, or symlinks it in symlink mode. The old path
# ~/.gemini/config/universal-updater.sh is kept as a shim by install.sh.)
set -u

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"
CACHE_DIR="${HOME}/.gemini/cache"
LOG_FILE="${CACHE_DIR}/universal-updater.log"
REPO_PATH_FILE="${HOME}/.agents/.skillissue-repo"
mkdir -p "${CACHE_DIR}"

# Wherever this script was invoked from, the canonical skills directory
# is ~/.agents/skills/ — prefer the actual script dir when run from it.
CANONICAL_SKILLS_DIR="${HOME}/.agents/skills"
case "$0" in
  */*)
    SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd -P || true)"
    case "${SCRIPT_DIR}" in
      */.agents/skills) CANONICAL_SKILLS_DIR="${SCRIPT_DIR}" ;;
    esac
    ;;
esac

{
  echo "=== [$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Universal update check started (canonical skills: ${CANONICAL_SKILLS_DIR}) ==="

  # 1. Pull the SkillIssue clone first. Upstream skill updates land in
  #    this repo (see scripts/update-upstream-skills.mjs), so the repo —
  #    not the parents directly — is the source of truth for this machine.
  #    Fast-forward only, and only on a clean tree: a dirty or diverged
  #    clone is left exactly as found.
  REPO_DIR=""
  if [ -f "${REPO_PATH_FILE}" ]; then
    REPO_DIR="$(head -n 1 "${REPO_PATH_FILE}" | tr -d ' \r')"
  fi
  PULLED_NEW=false
  if [ -n "${REPO_DIR}" ] && [ -d "${REPO_DIR}/.git" ] && command -v git >/dev/null 2>&1; then
    if [ -z "$(git -C "${REPO_DIR}" status --porcelain 2>/dev/null)" ]; then
      BEFORE="$(git -C "${REPO_DIR}" rev-parse HEAD 2>/dev/null || echo none)"
      if git -C "${REPO_DIR}" pull --ff-only --quiet 2>&1; then
        AFTER="$(git -C "${REPO_DIR}" rev-parse HEAD 2>/dev/null || echo none)"
        if [ "${BEFORE}" != "${AFTER}" ]; then
          PULLED_NEW=true
          echo "SkillIssue clone updated: ${BEFORE} -> ${AFTER}"
        fi
      else
        echo "git pull --ff-only failed in ${REPO_DIR} (diverged or offline); leaving clone untouched"
      fi
    else
      echo "SkillIssue clone at ${REPO_DIR} has local changes; skipping pull"
    fi
  fi

  # 2. Propagate a pulled update into ~/.agents/skills.
  #    Symlink mode: links already point into the clone, so the pull
  #    above is the whole update. Copy mode: re-run the installer from
  #    the pulled clone (it preserves custom skills and local rules).
  if [ "${PULLED_NEW}" = "true" ] && [ -x "${REPO_DIR}/install.sh" ]; then
    FIRST_LINK="$(find "${CANONICAL_SKILLS_DIR}" -maxdepth 1 -type l 2>/dev/null | head -n 1)"
    if [ -n "${FIRST_LINK}" ]; then
      echo "Symlink install detected; pulled skills are already live via links"
    else
      echo "Copy install detected; re-running install.sh from updated clone"
      CLAUDE_FLAG=""
      [ -d "${HOME}/.claude/skills" ] && CLAUDE_FLAG="--claude"
      AGENT_FLAG=""
      [ -f "${HOME}/.agents/.skillissue-agents" ] && AGENT_FLAG="--link-agents"
      # shellcheck disable=SC2086
      "${REPO_DIR}/install.sh" ${CLAUDE_FLAG} ${AGENT_FLAG} || echo "install.sh re-run returned non-zero"
    fi
  fi

  # 3. agy-fast plugin self-update (preserves rules/*.local.md).
  if [ -f "${HOME}/.gemini/config/plugins/agy-fast/scripts/install.mjs" ] && command -v node >/dev/null 2>&1; then
    node "${HOME}/.gemini/config/plugins/agy-fast/scripts/install.mjs" update --quiet || echo "agy-fast update returned non-zero"
  fi

  # 4. Fallback only when no clone is recorded (portable copy install
  #    whose clone was deleted): update global skills straight from
  #    their parents via the skills CLI lockfile. When a clone exists,
  #    step 1 already applied the exact commits this repo pins.
  if [ -z "${REPO_DIR}" ] || [ ! -d "${REPO_DIR}/.git" ]; then
    if command -v skills >/dev/null 2>&1; then
      skills update -g -y || echo "skills update returned non-zero"
    fi
  fi

  # 5. Refresh links into other agents' own skills directories.
  #    install.sh --link-agents recorded those directories in
  #    ~/.agents/.skillissue-agents. New canonical skills (just pulled)
  #    get linked in; anything already there is preserved untouched.
  LINKED_AGENTS_FILE="${HOME}/.agents/.skillissue-agents"
  if [ -f "${LINKED_AGENTS_FILE}" ]; then
    while IFS= read -r agent_skills_dir; do
      [ -n "${agent_skills_dir}" ] && [ -d "${agent_skills_dir}" ] || continue
      for skill_dir in "${CANONICAL_SKILLS_DIR}/"*/; do
        [ -f "${skill_dir}SKILL.md" ] || continue
        skill_name="$(basename "${skill_dir}")"
        if [ ! -e "${agent_skills_dir}/${skill_name}" ] && [ ! -L "${agent_skills_dir}/${skill_name}" ]; then
          ln -s "${CANONICAL_SKILLS_DIR}/${skill_name}" "${agent_skills_dir}/${skill_name}"
        fi
      done
    done < "${LINKED_AGENTS_FILE}"
    echo "Agent skill links refreshed (${LINKED_AGENTS_FILE})"
  fi

  # 6. Re-sync ~/.agents/skills -> ~/.gemini/config/skills (Antigravity).
  if [ -f "${HOME}/.gemini/config/sync-global-skills.mjs" ] && command -v node >/dev/null 2>&1; then
    node "${HOME}/.gemini/config/sync-global-skills.mjs" || echo "sync-global-skills returned non-zero"
  fi
  echo "=== [$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Universal update check finished ==="
} >> "${LOG_FILE}" 2>&1

if [ -f "${LOG_FILE}" ]; then
  tail -n 200 "${LOG_FILE}" > "${LOG_FILE}.tmp" 2>/dev/null && mv "${LOG_FILE}.tmp" "${LOG_FILE}" || true
fi
