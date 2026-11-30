#!/usr/bin/env bash
# Lint the integration and tests.
#
#   wsl -d Ubuntu-26.04 -- bash scripts/lint-wsl.sh
#   wsl -d Ubuntu-26.04 -- bash scripts/lint-wsl.sh --fix
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$HOME/.local/bin:$PATH"

RUFF=.venv-wsl/bin/ruff
if [ ! -x "$RUFF" ]; then
  echo "missing .venv-wsl; run scripts/bootstrap-wsl.sh first" >&2
  exit 1
fi

if [ "${1:-}" = "--fix" ]; then
  "$RUFF" check --fix .
else
  "$RUFF" check .
fi
