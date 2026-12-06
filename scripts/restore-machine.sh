#!/usr/bin/env bash
set -euo pipefail

# Convenience wrapper that delegates to the root install.sh script.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec "${REPO_ROOT}/install.sh" "$@"
