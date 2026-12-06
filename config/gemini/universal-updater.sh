#!/usr/bin/env sh
set -u

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"
CACHE_DIR="${HOME}/.gemini/cache"
LOG_FILE="${CACHE_DIR}/universal-updater.log"
mkdir -p "${CACHE_DIR}"

{
  echo "=== [$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Universal update check started ==="
  if [ -f "${HOME}/.gemini/config/plugins/agy-fast/scripts/install.mjs" ] && command -v node >/dev/null 2>&1; then
    node "${HOME}/.gemini/config/plugins/agy-fast/scripts/install.mjs" update --quiet || echo "agy-fast update returned non-zero"
  fi
  if command -v skills >/dev/null 2>&1; then
    skills update -g -y || echo "skills update returned non-zero"
  fi
  if [ -f "${HOME}/.gemini/config/sync-global-skills.mjs" ] && command -v node >/dev/null 2>&1; then
    node "${HOME}/.gemini/config/sync-global-skills.mjs" || echo "sync-global-skills returned non-zero"
  fi
  echo "=== [$(date -u '+%Y-%m-%dT%H:%M:%SZ')] Universal update check finished ==="
} >> "${LOG_FILE}" 2>&1

if [ -f "${LOG_FILE}" ]; then
  tail -n 200 "${LOG_FILE}" > "${LOG_FILE}.tmp" 2>/dev/null && mv "${LOG_FILE}.tmp" "${LOG_FILE}" || true
fi
