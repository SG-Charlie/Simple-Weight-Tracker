#!/usr/bin/env bash
# Install the test environment using zig's bundled C compiler, so no
# build-essential / sudo is required for lru-dict's source build.
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$HOME/.local/bin:$PATH"

if [ ! -x .venv-wsl/bin/python ]; then
  uv venv .venv-wsl --python 3.13
fi

uv pip install --python .venv-wsl ziglang
ZIG="$(.venv-wsl/bin/python -c 'import os, ziglang; print(os.path.join(os.path.dirname(ziglang.__file__), "zig"))')"
# distutils splits CC on whitespace, so use a space-free path.
mkdir -p "$HOME/.local/bin"
ln -sf "$ZIG" "$HOME/.local/bin/zig"
"$HOME/.local/bin/zig" version

# zig's linker (lld) rejects the GNU-specific --exclude-libs that sysconfig
# injects, so override LDSHARED with a minimal shared-library invocation.
CC="$HOME/.local/bin/zig cc" \
LDSHARED="$HOME/.local/bin/zig cc -shared" \
  uv pip install --python .venv-wsl \
    pytest pytest-homeassistant-custom-component ruff

echo "OK"
