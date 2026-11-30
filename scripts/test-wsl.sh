#!/usr/bin/env bash
# Run the test suite in WSL (Linux), where Home Assistant's dependencies
# have prebuilt wheels. Windows cannot build several of them.
#
#   wsl -d Ubuntu-26.04 -- bash scripts/test-wsl.sh
#   wsl -d Ubuntu-26.04 -- bash scripts/test-wsl.sh tests/test_scale.py -vv
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$HOME/.local/bin:$PATH"

if ! command -v uv >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
fi

if [ ! -x .venv-wsl/bin/python ]; then
  uv venv .venv-wsl --python 3.13
  uv pip install --python .venv-wsl \
    pytest pytest-homeassistant-custom-component ruff
fi

exec .venv-wsl/bin/python -m pytest "$@"
